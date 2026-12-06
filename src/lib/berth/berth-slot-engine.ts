import { VslBerthRec, VslPhaseCode, TrmlStoreSnapshot, appendTerminalJournalV1 } from '@/lib/store/terminal-state-store';

export interface BerthAllocRequestV1 {
  reqId: string;
  vslId: string;
  targetBrthCode: string;
  arrEpochMs: number;
  etdEpochMs: number;
  loMeters: number;
  draftMeters: number;
  nowEpochMs: number;
}

export interface BerthAllocOutcomeV1 {
  ok: boolean;
  code: string;
  vslId: string;
  brthCode: string;
  replayed?: boolean;
  phaseAfter?: VslPhaseCode;
}

export const BERTH_MAX_LO_BY_CODE: Record<string, { maxLo: number; maxDraft: number }> = {
  BTH_W1: { maxLo: 280, maxDraft: 13.5 },
  BTH_E2: { maxLo: 360, maxDraft: 15.5 },
  BTH_N1: { maxLo: 240, maxDraft: 12.0 },
  BTH_S3: { maxLo: 320, maxDraft: 14.5 },
  BTH_W4: { maxLo: 260, maxDraft: 12.8 },
};

export function validateBerthWindowV1(arrEpochMs: number, etdEpochMs: number): { valid: boolean; reason?: string } {
  if (!Number.isFinite(arrEpochMs) || !Number.isFinite(etdEpochMs)) {
    return { valid: false, reason: 'NON_FINITE_EPOCH' };
  }
  if (etdEpochMs <= arrEpochMs) {
    return { valid: false, reason: 'INVALID_STAY_WINDOW' };
  }
  const spanDays = (etdEpochMs - arrEpochMs) / (24 * 60 * 60 * 1000);
  if (spanDays > 180) {
    return { valid: false, reason: 'BERTH_SPAN_TOO_LONG' };
  }
  return { valid: true };
}

export function overlapsBerthWindowV1(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return Math.max(aStart, bStart) < Math.min(aEnd, bEnd);
}

export function allocateVesselBerthV1(
  store: TrmlStoreSnapshot,
  req: BerthAllocRequestV1
): BerthAllocOutcomeV1 {
  const vsl: VslBerthRec | undefined = store.vessels[req.vslId];
  if (!vsl) {
    return { ok: false, code: 'VESSEL_NOT_FOUND', vslId: req.vslId, brthCode: req.targetBrthCode };
  }
  if (vsl.phase === 'HELD') {
    return { ok: false, code: 'VESSEL_QUARANTINED', vslId: vsl.vslId, brthCode: vsl.brthCode, phaseAfter: vsl.phase };
  }
  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return { ok: false, code: 'VESSEL_CLOSED', vslId: vsl.vslId, brthCode: vsl.brthCode, phaseAfter: vsl.phase };
  }

  const winCheck = validateBerthWindowV1(req.arrEpochMs, req.etdEpochMs);
  if (!winCheck.valid) {
    return { ok: false, code: winCheck.reason || 'INVALID_WINDOW', vslId: vsl.vslId, brthCode: req.targetBrthCode };
  }

  const limits = BERTH_MAX_LO_BY_CODE[req.targetBrthCode];
  if (!limits) {
    return { ok: false, code: 'UNKNOWN_BERTH', vslId: vsl.vslId, brthCode: req.targetBrthCode };
  }
  if (req.loMeters > limits.maxLo || req.draftMeters > limits.maxDraft) {
    return { ok: false, code: 'DIMENSION_EXCEEDS_BERTH', vslId: vsl.vslId, brthCode: req.targetBrthCode };
  }

  for (const other of Object.values(store.vessels)) {
    if (other.vslId === vsl.vslId) continue;
    if (other.brthCode !== req.targetBrthCode) continue;
    if (other.phase === 'CANCELLED' || other.phase === 'SETTLED') continue;
    if (overlapsBerthWindowV1(req.arrEpochMs, req.etdEpochMs, other.arrEpochMs, other.etdEpochMs)) {
      return { ok: false, code: 'BERTH_SLOT_COLLISION', vslId: vsl.vslId, brthCode: req.targetBrthCode };
    }
  }

  vsl.brthCode = req.targetBrthCode;
  vsl.arrEpochMs = req.arrEpochMs;
  vsl.etdEpochMs = req.etdEpochMs;
  vsl.loMeters = req.loMeters;
  vsl.draftMeters = req.draftMeters;
  vsl.phase = 'BERTHED';

  appendTerminalJournalV1(store, {
    kindTag: 'BRTH_ALLOC_V1',
    entityId: req.reqId,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: 0,
    tsEpochMs: req.nowEpochMs,
    payloadJson: JSON.stringify({
      reqId: req.reqId,
      brthCode: req.targetBrthCode,
      arrEpochMs: req.arrEpochMs,
      etdEpochMs: req.etdEpochMs,
    }),
  });

  return {
    ok: true,
    code: 'ALLOCATED',
    vslId: vsl.vslId,
    brthCode: vsl.brthCode,
    phaseAfter: vsl.phase,
  };
}