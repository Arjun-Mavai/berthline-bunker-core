import {
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
} from '@/lib/store/terminal-state-store';

export interface VesselHoldAuditItemV1 {
  vslId: string;
  phase: string;
  holdTag?: string;
  revisionCount: number;
  holdJournalCount: number;
  latestRevTag?: string;
}

export interface QuarantineReleaseInputV1 {
  vslId: string;
  inspectorId: string;
  releaseNote: string;
  nowEpochMs: number;
}

export interface QuarantineReleaseOutcomeV1 {
  ok: boolean;
  code: string;
  vslId: string;
  phaseAfter: string;
}

export function listHeldManifestVesselsV1(store: TrmlStoreSnapshot): VesselHoldAuditItemV1[] {
  const out: VesselHoldAuditItemV1[] = [];
  for (const vsl of Object.values(store.vessels)) {
    const revs = store.revisionsByVsl[vsl.vslId] || [];
    const holdJournalCount = store.journal.filter(
      (j) => j.vslId === vsl.vslId && j.kindTag === 'MNF_HOLD_V1'
    ).length;
    if (vsl.phase === 'HELD' || holdJournalCount > 0) {
      out.push({
        vslId: vsl.vslId,
        phase: vsl.phase,
        holdTag: vsl.holdTag,
        revisionCount: revs.length,
        holdJournalCount,
        latestRevTag: revs.length > 0 ? revs[revs.length - 1].revTag : undefined,
      });
    }
  }
  return out;
}

export function releaseManifestOrQuarantineHoldV1(
  store: TrmlStoreSnapshot,
  input: QuarantineReleaseInputV1
): QuarantineReleaseOutcomeV1 {
  const vsl = store.vessels[input.vslId];
  if (!vsl) {
    return { ok: false, code: 'VESSEL_NOT_FOUND', vslId: input.vslId, phaseAfter: 'UNKNOWN' };
  }
  if (vsl.phase !== 'HELD') {
    return { ok: false, code: 'VESSEL_NOT_HELD', vslId: vsl.vslId, phaseAfter: vsl.phase };
  }
  if (!input.inspectorId.trim() || !input.releaseNote.trim()) {
    return { ok: false, code: 'RELEASE_AUDIT_FIELDS_REQUIRED', vslId: vsl.vslId, phaseAfter: vsl.phase };
  }

  const prevHoldTag = vsl.holdTag || 'UNSPECIFIED_HOLD';
  vsl.phase = 'BERTHED';
  vsl.holdTag = undefined;

  appendTerminalJournalV1(store, {
    kindTag: 'BRTH_RELEASE_V1',
    entityId: `REL_${vsl.vslId}_${input.nowEpochMs}`,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: 0,
    tsEpochMs: input.nowEpochMs,
    payloadJson: JSON.stringify({
      releasedFromHoldTag: prevHoldTag,
      inspectorId: input.inspectorId.trim(),
      releaseNote: input.releaseNote.trim(),
    }),
  });

  return {
    ok: true,
    code: 'RELEASED_TO_BERTHED',
    vslId: vsl.vslId,
    phaseAfter: vsl.phase,
  };
}