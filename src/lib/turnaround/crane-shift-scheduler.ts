import {
  PortCcyCode,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import { overlapsBerthWindowV1 } from '@/lib/berth/berth-slot-engine';

export type CraneShiftCodeV1 = 'DAY_SHIFT' | 'SWING_SHIFT' | 'NIGHT_SHIFT';

export interface QuayCraneUnitV1 {
  crnId: string;
  trmlCode: string;
  brthCode: string;
  maxLiftTons: number;
  hourlyChargeMicros: number;
  ccy: PortCcyCode;
  maintenanceMode?: boolean;
}

export interface CraneShiftAllocRecV1 {
  allocId: string;
  vslId: string;
  crnId: string;
  shiftCode: CraneShiftCodeV1;
  startEpochMs: number;
  endEpochMs: number;
  plannedMoves: number;
  chargeInAccCcy: number;
  allocatedEpochMs: number;
}

export interface CraneShiftAllocRequestV1 {
  allocId: string;
  vslId: string;
  crnId: string;
  shiftCode: CraneShiftCodeV1;
  startEpochMs: number;
  endEpochMs: number;
  plannedMoves: number;
  nowEpochMs: number;
}

export interface CraneShiftAllocOutcomeV1 {
  ok: boolean;
  code: string;
  allocation?: CraneShiftAllocRecV1;
}

export const DEFAULT_QUAY_CRANES_V1: Record<string, QuayCraneUnitV1> = {
  CRN_W1_A: {
    crnId: 'CRN_W1_A',
    trmlCode: 'INKDL',
    brthCode: 'BTH_W1',
    maxLiftTons: 65,
    hourlyChargeMicros: 950_000,
    ccy: 'USD',
  },
  CRN_W1_B: {
    crnId: 'CRN_W1_B',
    trmlCode: 'INKDL',
    brthCode: 'BTH_W1',
    maxLiftTons: 80,
    hourlyChargeMicros: 1_150_000,
    ccy: 'USD',
  },
  CRN_E2_A: {
    crnId: 'CRN_E2_A',
    trmlCode: 'KRPUS',
    brthCode: 'BTH_E2',
    maxLiftTons: 90,
    hourlyChargeMicros: 1_200_000,
    ccy: 'EUR',
  },
  CRN_N1_A: {
    crnId: 'CRN_N1_A',
    trmlCode: 'AEJEA',
    brthCode: 'BTH_N1',
    maxLiftTons: 70,
    hourlyChargeMicros: 1_050_000,
    ccy: 'SGD',
  },
  CRN_S3_A: {
    crnId: 'CRN_S3_A',
    trmlCode: 'NLRTM',
    brthCode: 'BTH_S3',
    maxLiftTons: 95,
    hourlyChargeMicros: 1_350_000,
    ccy: 'EUR',
  },
};

const craneAllocationsByStore = new WeakMap<TrmlStoreSnapshot, CraneShiftAllocRecV1[]>();

export function getCraneAllocationsV1(store: TrmlStoreSnapshot): CraneShiftAllocRecV1[] {
  let list = craneAllocationsByStore.get(store);
  if (!list) {
    list = [];
    craneAllocationsByStore.set(store, list);
  }
  return list;
}

export function computeCraneShiftHoursV1(startEpochMs: number, endEpochMs: number): number {
  if (!Number.isFinite(startEpochMs) || !Number.isFinite(endEpochMs) || endEpochMs <= startEpochMs) {
    return 0;
  }
  const hourMs = 60 * 60 * 1000;
  return Math.max(1, Math.ceil((endEpochMs - startEpochMs) / hourMs));
}

export function shiftMultiplierBpsV1(shiftCode: CraneShiftCodeV1): number {
  if (shiftCode === 'NIGHT_SHIFT') return 12_500; // +25%
  if (shiftCode === 'SWING_SHIFT') return 11_000; // +10%
  return 10_000; // base 100%
}

export function allocateQuayCraneShiftV1(
  store: TrmlStoreSnapshot,
  req: CraneShiftAllocRequestV1,
  cranes: Record<string, QuayCraneUnitV1> = DEFAULT_QUAY_CRANES_V1
): CraneShiftAllocOutcomeV1 {
  const vsl = store.vessels[req.vslId];
  if (!vsl) {
    return { ok: false, code: 'VESSEL_NOT_FOUND' };
  }
  if (vsl.phase === 'HELD') {
    return { ok: false, code: 'VESSEL_QUARANTINED' };
  }
  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return { ok: false, code: 'VESSEL_CLOSED' };
  }

  const crane = Object.prototype.hasOwnProperty.call(cranes, req.crnId) ? cranes[req.crnId] : undefined;
  if (!crane) {
    return { ok: false, code: 'CRANE_NOT_FOUND' };
  }
  if (crane.maintenanceMode) {
    return { ok: false, code: 'CRANE_IN_MAINTENANCE' };
  }
  if (crane.trmlCode !== vsl.trmlCode || crane.brthCode !== vsl.brthCode) {
    return { ok: false, code: 'CRANE_BERTH_MISMATCH' };
  }

  if (!Number.isFinite(req.startEpochMs) || !Number.isFinite(req.endEpochMs) || req.endEpochMs <= req.startEpochMs) {
    return { ok: false, code: 'INVALID_SHIFT_WINDOW' };
  }
  if (!Number.isFinite(req.plannedMoves) || req.plannedMoves <= 0) {
    return { ok: false, code: 'INVALID_PLANNED_MOVES' };
  }

  const list = getCraneAllocationsV1(store);
  if (list.some((a) => a.allocId === req.allocId)) {
    return { ok: false, code: 'DUPLICATE_ALLOC_ID' };
  }

  for (const existing of list) {
    if (existing.crnId !== crane.crnId) continue;
    if (overlapsBerthWindowV1(req.startEpochMs, req.endEpochMs, existing.startEpochMs, existing.endEpochMs)) {
      return { ok: false, code: 'CRANE_WINDOW_CONFLICT' };
    }
  }

  const hours = computeCraneShiftHoursV1(req.startEpochMs, req.endEpochMs);
  const multBps = shiftMultiplierBpsV1(req.shiftCode);
  const rawCraneCharge = Math.round((hours * crane.hourlyChargeMicros * multBps) / 10_000);
  const chargeInAccCcy = convertPortMicrosV1(rawCraneCharge, crane.ccy, vsl.accCcy);

  const rec: CraneShiftAllocRecV1 = {
    allocId: req.allocId,
    vslId: vsl.vslId,
    crnId: crane.crnId,
    shiftCode: req.shiftCode,
    startEpochMs: req.startEpochMs,
    endEpochMs: req.endEpochMs,
    plannedMoves: Math.round(req.plannedMoves),
    chargeInAccCcy,
    allocatedEpochMs: req.nowEpochMs,
  };

  list.push(rec);
  vsl.crnUsageUnits += rec.plannedMoves;
  vsl.trfGrossMicros += chargeInAccCcy;

  appendTerminalJournalV1(store, {
    kindTag: 'CRN_TELEM_V1',
    entityId: rec.allocId,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: chargeInAccCcy,
    tsEpochMs: req.nowEpochMs,
    payloadJson: JSON.stringify({
      crnId: crane.crnId,
      shiftCode: req.shiftCode,
      hours,
      plannedMoves: rec.plannedMoves,
      chargeInAccCcy,
    }),
  });

  return { ok: true, code: 'SHIFT_ALLOCATED', allocation: rec };
}