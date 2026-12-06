import { TrmlStoreSnapshot, VslBerthRec, appendTerminalJournalV1 } from '@/lib/store/terminal-state-store';
import { overlapsBerthWindowV1 } from '@/lib/berth/berth-slot-engine';

export interface BerthConflictItemV1 {
  primaryVslId: string;
  conflictingVslId: string;
  brthCode: string;
  overlapStartMs: number;
  overlapEndMs: number;
  severity: 'HARD_OVERLAP' | 'HELD_BLOCK';
}

export function scanBerthConflictsV1(store: TrmlStoreSnapshot): BerthConflictItemV1[] {
  const list: VslBerthRec[] = Object.values(store.vessels).filter(
    (v) => v.phase !== 'CANCELLED' && v.phase !== 'SETTLED'
  );
  const found: BerthConflictItemV1[] = [];

  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a.brthCode !== b.brthCode) continue;
      if (!overlapsBerthWindowV1(a.arrEpochMs, a.etdEpochMs, b.arrEpochMs, b.etdEpochMs)) continue;
      const overlapStartMs = Math.max(a.arrEpochMs, b.arrEpochMs);
      const overlapEndMs = Math.min(a.etdEpochMs, b.etdEpochMs);
      const isHeld = a.phase === 'HELD' || b.phase === 'HELD';
      found.push({
        primaryVslId: a.vslId,
        conflictingVslId: b.vslId,
        brthCode: a.brthCode,
        overlapStartMs,
        overlapEndMs,
        severity: isHeld ? 'HELD_BLOCK' : 'HARD_OVERLAP',
      });
    }
  }
  return found;
}

export function lockVesselQuarantineV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  holdTag: string,
  tsEpochMs: number
): { ok: boolean; code: string } {
  const vsl = store.vessels[vslId];
  if (!vsl) {
    return { ok: false, code: 'VESSEL_NOT_FOUND' };
  }
  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return { ok: false, code: 'VESSEL_CLOSED' };
  }
  if (vsl.phase === 'HELD') {
    return { ok: true, code: 'ALREADY_HELD' };
  }

  vsl.phase = 'HELD';
  vsl.holdTag = holdTag;

  appendTerminalJournalV1(store, {
    kindTag: 'BRTH_LOCK_V1',
    entityId: `${vslId}:${tsEpochMs}`,
    vslId,
    ccy: vsl.accCcy,
    amtMicros: 0,
    tsEpochMs,
    payloadJson: JSON.stringify({ vslId, holdTag, brthCode: vsl.brthCode }),
  });

  return { ok: true, code: 'LOCKED' };
}

export function releaseVesselQuarantineV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  supervisorId: string,
  qaToken: string,
  tsEpochMs: number
): { ok: boolean; code: string } {
  const vsl = store.vessels[vslId];
  if (!vsl) {
    return { ok: false, code: 'VESSEL_NOT_FOUND' };
  }
  if (vsl.phase !== 'HELD') {
    return { ok: false, code: 'NOT_HELD' };
  }
  if (!supervisorId.trim() || !qaToken.trim()) {
    return { ok: false, code: 'MISSING_CLEARANCE_CREDS' };
  }

  vsl.phase = 'BERTHED';
  vsl.holdTag = undefined;

  appendTerminalJournalV1(store, {
    kindTag: 'BRTH_RELEASE_V1',
    entityId: `${vslId}:REL:${tsEpochMs}`,
    vslId,
    ccy: vsl.accCcy,
    amtMicros: 0,
    tsEpochMs,
    payloadJson: JSON.stringify({ vslId, supervisorId, qaToken }),
  });

  return { ok: true, code: 'RELEASED' };
}