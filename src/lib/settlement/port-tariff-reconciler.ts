import {
  PortCcyCode,
  TrfNoteRec,
  TrmlStoreSnapshot,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';

export interface ReconcileVesselRowV1 {
  vslId: string;
  accCcy: PortCcyCode;
  grossMicros: number;
  liveNoteCreditMicros: number;
  netPayableMicros: number;
  overCreditMicros: number;
  driftMicros: number;
  matched: boolean;
}

export function isNoteActiveForVesselV1(
  note: TrfNoteRec,
  vslId: string,
  allNotes: TrfNoteRec[],
  asOfEpochMs?: number
): boolean {
  if (note.vslId !== vslId) return false;
  if (note.state === 'DRAFT' || note.state === 'VOIDED' || note.state === 'SUPERSEDED') {
    return false;
  }
  if (typeof asOfEpochMs === 'number' && note.issuedEpochMs > asOfEpochMs) {
    return false;
  }
  if (note.replacedByNoteId) {
    const replacement = allNotes.find((n) => n.noteId === note.replacedByNoteId);
    if (replacement && replacement.state === 'POSTED') {
      if (typeof asOfEpochMs !== 'number' || replacement.issuedEpochMs <= asOfEpochMs) {
        return false;
      }
    }
  }
  return true;
}

export function reconcileVesselTariffsV1(
  store: TrmlStoreSnapshot,
  vslIds?: string[],
  asOfEpochMs?: number
): ReconcileVesselRowV1[] {
  const targetIds = vslIds && vslIds.length > 0 ? vslIds : Object.keys(store.vessels);
  const rows: ReconcileVesselRowV1[] = [];

  for (const vslId of targetIds) {
    const vsl = store.vessels[vslId];
    if (!vsl) continue;

    let rawCreditInAcc = 0;
    for (const note of store.notes) {
      if (!isNoteActiveForVesselV1(note, vsl.vslId, store.notes, asOfEpochMs)) continue;
      rawCreditInAcc += convertPortMicrosV1(note.amtMicros, note.ccy, vsl.accCcy);
    }

    const flooredCredit = Math.max(0, Math.round(rawCreditInAcc));
    const gross = vsl.trfGrossMicros;
    const effectiveGross = Math.max(0, gross);
    const overCreditMicros =
      effectiveGross > 0 && flooredCredit > effectiveGross ? flooredCredit - effectiveGross : 0;
    const appliedCredit = Math.min(effectiveGross, flooredCredit);
    const netPayableMicros = gross - appliedCredit;
    const driftMicros = netPayableMicros - (gross - appliedCredit);

    rows.push({
      vslId: vsl.vslId,
      accCcy: vsl.accCcy,
      grossMicros: gross,
      liveNoteCreditMicros: flooredCredit,
      netPayableMicros,
      overCreditMicros,
      driftMicros,
      matched: driftMicros === 0,
    });
  }

  return rows;
}