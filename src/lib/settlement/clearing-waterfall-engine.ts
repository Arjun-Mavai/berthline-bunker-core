import {
  PortCcyCode,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import { isNoteActiveForVesselV1 } from '@/lib/settlement/port-tariff-reconciler';

export interface SettlementPaymentLegV1 {
  legId: string;
  vslId: string;
  ccy: PortCcyCode;
  amtMicros: number;
  spreadBps: number;
}

export interface ClearingWaterfallResultV1 {
  vslId: string;
  accCcy: PortCcyCode;
  grossBillMicros: number;
  noteCreditMicros: number;
  netBeforePayMicros: number;
  creditedPayMicros: number;
  fxSpreadMarginMicros: number;
  remainingBalanceMicros: number;
  overpaidMicros: number;
  unappliedNoteCreditMicros: number;
  statusTag: 'CLEARED' | 'PARTIAL' | 'OVERPAID';
}

export function runClearingWaterfallV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  legs: SettlementPaymentLegV1[],
  nowEpochMs: number
): ClearingWaterfallResultV1 {
  const vsl = store.vessels[vslId];
  if (!vsl) {
    throw new Error('VESSEL_NOT_FOUND');
  }

  const grossBillMicros = vsl.trfGrossMicros + vsl.bnkrFeeMicros;
  let rawNoteMicros = 0;
  for (const note of store.notes) {
    if (!isNoteActiveForVesselV1(note, vsl.vslId, store.notes)) continue;
    rawNoteMicros += convertPortMicrosV1(note.amtMicros, note.ccy, vsl.accCcy);
  }

  const boundedNote = Math.max(0, Math.round(rawNoteMicros));
  const noteCreditMicros = Math.min(grossBillMicros, boundedNote);
  const unappliedNoteCreditMicros = Math.max(0, boundedNote - grossBillMicros);
  const netBeforePayMicros = Math.max(0, grossBillMicros - noteCreditMicros);

  let creditedPayMicros = 0;
  let fxSpreadMarginMicros = 0;

  for (const leg of legs) {
    if (leg.vslId !== vsl.vslId) continue;
    if (!Number.isFinite(leg.amtMicros) || leg.amtMicros <= 0) continue;
    const midConverted = convertPortMicrosV1(leg.amtMicros, leg.ccy, vsl.accCcy);
    const bps = Math.max(0, Math.min(5000, Math.round(leg.spreadBps)));
    const spreadCost = Math.round((midConverted * bps) / 10_000);
    const netCredited = Math.max(0, midConverted - spreadCost);
    creditedPayMicros += netCredited;
    fxSpreadMarginMicros += spreadCost;
  }

  const diff = netBeforePayMicros - creditedPayMicros;
  const remainingBalanceMicros = diff > 0 ? diff : 0;
  const overpaidMicros = diff < 0 ? Math.abs(diff) : 0;

  let statusTag: ClearingWaterfallResultV1['statusTag'] = 'PARTIAL';
  if (overpaidMicros > 0) statusTag = 'OVERPAID';
  else if (remainingBalanceMicros === 0) statusTag = 'CLEARED';

  appendTerminalJournalV1(store, {
    kindTag: 'STTL_CLEAR_V1',
    entityId: `${vsl.vslId}:${nowEpochMs}`,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: creditedPayMicros,
    tsEpochMs: nowEpochMs,
    payloadJson: JSON.stringify({
      remainingBalanceMicros,
      overpaidMicros,
      fxSpreadMarginMicros,
      statusTag,
    }),
  });

  return {
    vslId: vsl.vslId,
    accCcy: vsl.accCcy,
    grossBillMicros,
    noteCreditMicros,
    netBeforePayMicros,
    creditedPayMicros,
    fxSpreadMarginMicros,
    remainingBalanceMicros,
    overpaidMicros,
    unappliedNoteCreditMicros,
    statusTag,
  };
}