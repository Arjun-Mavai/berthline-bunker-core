import { TrmlStoreSnapshot, VslBerthRec } from '@/lib/store/terminal-state-store';
import { BERTH_MAX_LO_BY_CODE, overlapsBerthWindowV1 } from '@/lib/berth/berth-slot-engine';

export interface BerthCandidateSlotV1 {
  vslId: string;
  brthCode: string;
  fitsDimensions: boolean;
  hasWindowClash: boolean;
  priorityScore: number;
}

export function scoreBerthCandidatesForVesselV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  arrEpochMs: number,
  etdEpochMs: number
): BerthCandidateSlotV1[] {
  const vsl: VslBerthRec | undefined = store.vessels[vslId];
  if (!vsl) return [];

  const candidates: BerthCandidateSlotV1[] = [];
  for (const [brthCode, caps] of Object.entries(BERTH_MAX_LO_BY_CODE)) {
    const fitsDimensions = vsl.loMeters <= caps.maxLo && vsl.draftMeters <= caps.maxDraft;
    let hasWindowClash = false;

    for (const other of Object.values(store.vessels)) {
      if (other.vslId === vsl.vslId) continue;
      if (other.brthCode !== brthCode) continue;
      if (other.phase === 'CANCELLED' || other.phase === 'SETTLED') continue;
      if (overlapsBerthWindowV1(arrEpochMs, etdEpochMs, other.arrEpochMs, other.etdEpochMs)) {
        hasWindowClash = true;
        break;
      }
    }

    let priorityScore = 100;
    if (brthCode === vsl.brthCode) priorityScore += 25;
    if (!fitsDimensions) priorityScore -= 80;
    if (hasWindowClash) priorityScore -= 60;

    candidates.push({
      vslId: vsl.vslId,
      brthCode,
      fitsDimensions,
      hasWindowClash,
      priorityScore,
    });
  }

  return candidates.sort((a, b) => b.priorityScore - a.priorityScore);
}