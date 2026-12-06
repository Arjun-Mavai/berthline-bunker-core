import {
  FuelGradeCode,
  PortCcyCode,
  TrmlStoreSnapshot,
  TrfNoteRec,
  appendTerminalJournalV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import {
  BunkerSampleReadingV1,
  evaluateBunkerQualitySampleV1,
} from '@/lib/bunker/bunker-iso-quality';

export interface BunkerClaimInputV1 {
  claimId: string;
  vslId: string;
  drawId: string;
  grade: FuelGradeCode;
  claimedUnits: number;
  unitPriceMicros: number;
  ccy: PortCcyCode;
  reading: BunkerSampleReadingV1;
  nowEpochMs: number;
}

export interface BunkerClaimOutcomeV1 {
  ok: boolean;
  code: string;
  claimId: string;
  vslId: string;
  grossClaimMicros: number;
  approvedCreditMicros: number;
  appliedBps: number;
  breachCodes: string[];
  issuedNoteId?: string;
}

export function settleBunkerOffSpecClaimV1(
  store: TrmlStoreSnapshot,
  input: BunkerClaimInputV1
): BunkerClaimOutcomeV1 {
  const vsl = store.vessels[input.vslId];
  if (!vsl) {
    return {
      ok: false,
      code: 'VESSEL_NOT_FOUND',
      claimId: input.claimId,
      vslId: input.vslId,
      grossClaimMicros: 0,
      approvedCreditMicros: 0,
      appliedBps: 0,
      breachCodes: [],
    };
  }

  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return {
      ok: false,
      code: 'VESSEL_CLOSED',
      claimId: input.claimId,
      vslId: vsl.vslId,
      grossClaimMicros: 0,
      approvedCreditMicros: 0,
      appliedBps: 0,
      breachCodes: [],
    };
  }

  const draw = store.draws.find((d) => d.drawId === input.drawId && d.vslId === vsl.vslId);
  if (!draw) {
    return {
      ok: false,
      code: 'DRAW_NOT_FOUND_FOR_VESSEL',
      claimId: input.claimId,
      vslId: vsl.vslId,
      grossClaimMicros: 0,
      approvedCreditMicros: 0,
      appliedBps: 0,
      breachCodes: [],
    };
  }

  if (!Number.isFinite(input.claimedUnits) || input.claimedUnits <= 0 || input.claimedUnits > draw.grantedUnits) {
    return {
      ok: false,
      code: 'INVALID_CLAIMED_UNITS',
      claimId: input.claimId,
      vslId: vsl.vslId,
      grossClaimMicros: 0,
      approvedCreditMicros: 0,
      appliedBps: 0,
      breachCodes: [],
    };
  }

  const safeUnitPrice = Math.max(0, Math.round(input.unitPriceMicros));
  const grossClaimMicros = Math.round(input.claimedUnits * safeUnitPrice);
  const verdict = evaluateBunkerQualitySampleV1(input.reading);

  if (verdict.compliant || verdict.recommendedDiscountBps <= 0) {
    return {
      ok: true,
      code: 'NO_OFFSPEC_BREACH',
      claimId: input.claimId,
      vslId: vsl.vslId,
      grossClaimMicros,
      approvedCreditMicros: 0,
      appliedBps: 0,
      breachCodes: verdict.breachCodes,
    };
  }

  const rawCreditInClaimCcy = Math.round((grossClaimMicros * verdict.recommendedDiscountBps) / 10_000);
  const approvedCreditMicros = Math.max(
    0,
    convertPortMicrosV1(rawCreditInClaimCcy, input.ccy, vsl.accCcy)
  );

  const noteId = `NOTE_CLM_${input.claimId}`;
  const existingNote = store.notes.find((n) => n.noteId === noteId);
  if (!existingNote) {
    const noteRec: TrfNoteRec = {
      noteId,
      vslId: vsl.vslId,
      opId: 'BUNKERING_CLAIMS_DESK',
      ccy: vsl.accCcy,
      amtMicros: approvedCreditMicros,
      state: 'POSTED',
      issuedEpochMs: input.nowEpochMs,
      noteKind: 'FUEL_REBATE',
    };
    store.notes.push(noteRec);
  }

  appendTerminalJournalV1(store, {
    kindTag: 'STTL_CLEAR_V1',
    entityId: input.claimId,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: approvedCreditMicros,
    tsEpochMs: input.nowEpochMs,
    payloadJson: JSON.stringify({
      drawId: input.drawId,
      appliedBps: verdict.recommendedDiscountBps,
      breachCodes: verdict.breachCodes,
      noteId,
    }),
  });

  return {
    ok: true,
    code: 'CLAIM_CREDITED',
    claimId: input.claimId,
    vslId: vsl.vslId,
    grossClaimMicros,
    approvedCreditMicros,
    appliedBps: verdict.recommendedDiscountBps,
    breachCodes: verdict.breachCodes,
    issuedNoteId: noteId,
  };
}