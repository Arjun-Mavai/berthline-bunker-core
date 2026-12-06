import {
  BnkrDrawRec,
  BnkrPoolRec,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
} from '@/lib/store/terminal-state-store';

export interface BunkerDrawInputV1 {
  drawId: string;
  vslId: string;
  poolId: string;
  reqUnits: number;
  nowEpochMs: number;
}

export interface BunkerDrawResultV1 {
  ok: boolean;
  code: string;
  draw?: BnkrDrawRec;
  replayed?: boolean;
}

export function getPoolRemainingUnitsV1(pool: BnkrPoolRec): number {
  const rem = pool.availUnits - pool.reservedUnits;
  return rem > 0 ? rem : 0;
}

export function getPriorDrawTotalsForPoolV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  poolId: string
): { priorUnits: number; priorCostMicros: number } {
  let priorUnits = 0;
  let priorCostMicros = 0;
  for (const d of store.draws) {
    if (d.vslId === vslId && d.poolId === poolId) {
      priorUnits += d.grantedUnits;
      priorCostMicros += d.costMicros;
    }
  }
  return { priorUnits, priorCostMicros };
}

export function executeBunkerDrawV1(
  store: TrmlStoreSnapshot,
  input: BunkerDrawInputV1
): BunkerDrawResultV1 {
  const existing = store.draws.find((d) => d.drawId === input.drawId);
  if (existing) {
    const sameVsl = existing.vslId === input.vslId;
    const samePool = existing.poolId === input.poolId;
    const sameReq = existing.reqUnits === input.reqUnits;
    if (sameVsl && samePool && sameReq) {
      return { ok: true, code: 'REPLAYED', draw: existing, replayed: true };
    }
    return { ok: false, code: 'DRAW_ID_CONFLICT' };
  }

  const vsl = store.vessels[input.vslId];
  if (!vsl) {
    return { ok: false, code: 'VESSEL_NOT_FOUND' };
  }
  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return { ok: false, code: 'VESSEL_CLOSED' };
  }

  const pool = store.pools[input.poolId];
  if (!pool) {
    return { ok: false, code: 'POOL_NOT_FOUND' };
  }

  if (!Number.isFinite(input.reqUnits) || input.reqUnits <= 0) {
    return { ok: false, code: 'INVALID_DRAW_UNITS' };
  }

  const remUnits = getPoolRemainingUnitsV1(pool);
  if (remUnits <= 0) {
    return { ok: false, code: 'POOL_EXHAUSTED' };
  }

  const grantedUnits = Math.min(remUnits, Math.round(input.reqUnits));
  if (grantedUnits <= 0) {
    return { ok: false, code: 'PAYOUT_ROUNDS_TO_ZERO' };
  }

  const priors = getPriorDrawTotalsForPoolV1(store, vsl.vslId, pool.poolId);
  const costMicros = grantedUnits * pool.unitCostMicros;

  const drawRec: BnkrDrawRec = {
    drawId: input.drawId,
    vslId: vsl.vslId,
    poolId: pool.poolId,
    grade: pool.grade,
    reqUnits: input.reqUnits,
    grantedUnits,
    costMicros,
    priorUnits: priors.priorUnits,
    priorCostMicros: priors.priorCostMicros,
    drawnEpochMs: input.nowEpochMs,
  };

  appendTerminalJournalV1(store, {
    kindTag: 'BNKR_DRAW_V1',
    entityId: drawRec.drawId,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: costMicros,
    tsEpochMs: input.nowEpochMs,
    payloadJson: JSON.stringify(drawRec),
  });

  pool.reservedUnits += grantedUnits;
  vsl.bnkrFeeMicros += costMicros;
  store.draws.push(drawRec);

  return { ok: true, code: 'GRANTED', draw: drawRec };
}

export function runBatchBunkerDrawsV1(
  store: TrmlStoreSnapshot,
  inputs: BunkerDrawInputV1[]
): BunkerDrawResultV1[] {
  const seenIds = new Set<string>();
  const batchReserved: Record<string, number> = {};
  const results: BunkerDrawResultV1[] = [];

  for (const item of inputs) {
    if (seenIds.has(item.drawId)) {
      results.push({ ok: false, code: 'DUPLICATE_DRAW_ID' });
      continue;
    }
    seenIds.add(item.drawId);

    const pool = store.pools[item.poolId];
    if (!pool) {
      results.push({ ok: false, code: 'POOL_NOT_FOUND' });
      continue;
    }
    const alreadyInBatch = batchReserved[pool.poolId] || 0;
    const effectiveAvail = Math.max(0, pool.availUnits - pool.reservedUnits - alreadyInBatch);
    if (effectiveAvail <= 0 || item.reqUnits <= 0) {
      results.push({ ok: false, code: 'POOL_EXHAUSTED' });
      continue;
    }
    const grantedUnits = Math.min(effectiveAvail, Math.round(item.reqUnits));
    batchReserved[pool.poolId] = alreadyInBatch + grantedUnits;
    const costMicros = grantedUnits * pool.unitCostMicros;
    results.push({
      ok: true,
      code: 'BATCH_GRANTED',
      draw: {
        drawId: item.drawId,
        vslId: item.vslId,
        poolId: pool.poolId,
        grade: pool.grade,
        reqUnits: item.reqUnits,
        grantedUnits,
        costMicros,
        priorUnits: 0,
        priorCostMicros: 0,
        drawnEpochMs: item.nowEpochMs,
      },
    });
  }
  return results;
}