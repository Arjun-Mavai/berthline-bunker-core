import {
  VslManifestLine,
  VslManifestRevRec,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
  computeSimpleDigestV1,
} from '@/lib/store/terminal-state-store';
import { diffManifestLinesV1 } from '@/lib/settlement/manifest-diff-calculator';
import { persistJournalEntriesAtomicV1 } from '@/lib/audit/vault-file-persister';

export interface ManifestAmendInputV1 {
  vslId: string;
  revTag: string;
  lines: VslManifestLine[];
  nowEpochMs: number;
}

export interface ManifestAmendOutcomeV1 {
  ok: boolean;
  code: string;
  vslId: string;
  revision?: VslManifestRevRec;
  netQtyDelta: number;
  removedLineCount: number;
  anyHsChanged: boolean;
  requiresReinspection: boolean;
  phaseAfter: string;
  persistedToDisk: boolean;
}

export function sanitizeManifestLinesV1(rawLines: VslManifestLine[]): {
  ok: boolean;
  code?: string;
  lines: VslManifestLine[];
} {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 500) {
    return { ok: false, code: 'INVALID_LINE_COUNT', lines: [] };
  }

  const seenLineNos = new Set<string>();
  const cleaned: VslManifestLine[] = [];

  for (const item of rawLines) {
    const lineNo = String(item.lineNo || '').trim();
    const hsCode = String(item.hsCode || '').trim();
    const cargoSku = String(item.cargoSku || '').trim();
    const qtyUnits = Number(item.qtyUnits);
    const unitValMicros = Number(item.unitValMicros);

    if (!lineNo || lineNo.length > 64) {
      return { ok: false, code: 'INVALID_LINE_NO', lines: [] };
    }
    if (seenLineNos.has(lineNo)) {
      return { ok: false, code: 'DUPLICATE_LINE_NO', lines: [] };
    }
    seenLineNos.add(lineNo);

    if (!hsCode || hsCode.length > 32) {
      return { ok: false, code: 'INVALID_HS_CODE', lines: [] };
    }
    if (!cargoSku || cargoSku.length > 64) {
      return { ok: false, code: 'INVALID_CARGO_SKU', lines: [] };
    }
    if (!Number.isFinite(qtyUnits) || qtyUnits < 0) {
      return { ok: false, code: 'INVALID_QTY_UNITS', lines: [] };
    }
    if (!Number.isFinite(unitValMicros) || unitValMicros < 0) {
      return { ok: false, code: 'INVALID_UNIT_VALUE', lines: [] };
    }

    cleaned.push({
      lineNo,
      hsCode,
      cargoSku,
      qtyUnits,
      unitValMicros: Math.round(unitValMicros),
      ccy: item.ccy,
    });
  }

  return { ok: true, lines: cleaned };
}

export function submitManifestAmendmentV1(
  store: TrmlStoreSnapshot,
  input: ManifestAmendInputV1
): ManifestAmendOutcomeV1 {
  const vsl = store.vessels[input.vslId];
  if (!vsl) {
    return {
      ok: false,
      code: 'VESSEL_NOT_FOUND',
      vslId: input.vslId,
      netQtyDelta: 0,
      removedLineCount: 0,
      anyHsChanged: false,
      requiresReinspection: false,
      phaseAfter: 'UNKNOWN',
      persistedToDisk: false,
    };
  }

  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return {
      ok: false,
      code: 'VESSEL_CLOSED',
      vslId: vsl.vslId,
      netQtyDelta: 0,
      removedLineCount: 0,
      anyHsChanged: false,
      requiresReinspection: false,
      phaseAfter: vsl.phase,
      persistedToDisk: false,
    };
  }

  const revTag = String(input.revTag || '').trim();
  if (!revTag || revTag.length > 64) {
    return {
      ok: false,
      code: 'INVALID_REV_TAG',
      vslId: vsl.vslId,
      netQtyDelta: 0,
      removedLineCount: 0,
      anyHsChanged: false,
      requiresReinspection: false,
      phaseAfter: vsl.phase,
      persistedToDisk: false,
    };
  }

  const existingRevs = store.revisionsByVsl[vsl.vslId] || [];
  if (existingRevs.some((r) => r.revTag === revTag)) {
    return {
      ok: false,
      code: 'DUPLICATE_REV_TAG',
      vslId: vsl.vslId,
      netQtyDelta: 0,
      removedLineCount: 0,
      anyHsChanged: false,
      requiresReinspection: false,
      phaseAfter: vsl.phase,
      persistedToDisk: false,
    };
  }

  const lineCheck = sanitizeManifestLinesV1(input.lines);
  if (!lineCheck.ok) {
    return {
      ok: false,
      code: lineCheck.code || 'INVALID_MANIFEST_LINES',
      vslId: vsl.vslId,
      netQtyDelta: 0,
      removedLineCount: 0,
      anyHsChanged: false,
      requiresReinspection: false,
      phaseAfter: vsl.phase,
      persistedToDisk: false,
    };
  }

  const prevRev = existingRevs.length > 0 ? existingRevs[existingRevs.length - 1] : undefined;
  const diff = diffManifestLinesV1(prevRev ? prevRev.lines : [], lineCheck.lines);
  const requiresReinspection = diff.requiresReinspection;

  const alreadyHeld = vsl.phase === 'HELD';
  const holdTriggered = requiresReinspection && !alreadyHeld;
  const nextPhase = holdTriggered ? 'HELD' : vsl.phase;
  const nextHoldTag = holdTriggered ? 'MANIFEST_REINSPECTION_HOLD' : vsl.holdTag;

  const nextSeq = existingRevs.length + 1;
  const canonicalLinesJson = JSON.stringify(
    [...lineCheck.lines].sort((a, b) => a.lineNo.localeCompare(b.lineNo))
  );
  const linesDigest = computeSimpleDigestV1(canonicalLinesJson);

  const revRec: VslManifestRevRec = {
    revSeq: nextSeq,
    revTag,
    vslId: vsl.vslId,
    submittedEpochMs: input.nowEpochMs,
    lines: lineCheck.lines,
    linesDigest,
    holdTriggered,
  };

  const journalSnapshotBefore = store.journal.length;
  const revEntry = appendTerminalJournalV1(store, {
    kindTag: 'MNF_REV_V1',
    entityId: revTag,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: 0,
    tsEpochMs: input.nowEpochMs,
    payloadJson: JSON.stringify({
      revSeq: nextSeq,
      linesDigest,
      netQtyDelta: diff.netQtyDelta,
      removedLineCount: diff.removedLineCount,
      anyHsChanged: diff.anyHsChanged,
      requiresReinspection,
    }),
  });

  const entriesToPersist = [revEntry];
  if (holdTriggered) {
    const holdEntry = appendTerminalJournalV1(store, {
      kindTag: 'MNF_HOLD_V1',
      entityId: `${revTag}:HOLD`,
      vslId: vsl.vslId,
      ccy: vsl.accCcy,
      amtMicros: 0,
      tsEpochMs: input.nowEpochMs,
      payloadJson: JSON.stringify({
        revSeq: nextSeq,
        revTag,
        reason: 'MANIFEST_REINSPECTION_HOLD',
      }),
    });
    entriesToPersist.push(holdEntry);
  }

  const diskRes = persistJournalEntriesAtomicV1(store, entriesToPersist);
  if (!diskRes.persisted) {
    store.journal.splice(journalSnapshotBefore);
    return {
      ok: false,
      code: 'JOURNAL_COMMIT_FAILED',
      vslId: vsl.vslId,
      netQtyDelta: diff.netQtyDelta,
      removedLineCount: diff.removedLineCount,
      anyHsChanged: diff.anyHsChanged,
      requiresReinspection,
      phaseAfter: vsl.phase,
      persistedToDisk: false,
    };
  }

  if (!store.revisionsByVsl[vsl.vslId]) {
    store.revisionsByVsl[vsl.vslId] = [];
  }
  store.revisionsByVsl[vsl.vslId].push(revRec);
  vsl.phase = nextPhase;
  vsl.holdTag = nextHoldTag;

  return {
    ok: true,
    code: holdTriggered ? 'AMENDED_AND_HELD' : 'AMENDED',
    vslId: vsl.vslId,
    revision: revRec,
    netQtyDelta: diff.netQtyDelta,
    removedLineCount: diff.removedLineCount,
    anyHsChanged: diff.anyHsChanged,
    requiresReinspection,
    phaseAfter: vsl.phase,
    persistedToDisk: true,
  };
}