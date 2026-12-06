import {
  FuelGradeCode,
  PortCcyCode,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';

export interface BargeTankAssetV1 {
  bargeId: string;
  bargeName: string;
  trmlCode: string;
  grade: FuelGradeCode;
  capacityUnits: number;
  loadedUnits: number;
  flowRateUnitsPerHour: number;
  pumpFeeMicrosPerHour: number;
  ccy: PortCcyCode;
  statusCode: 'STANDBY' | 'PUMPING' | 'MAINTENANCE';
}

export interface BargeTransferInputV1 {
  xferId: string;
  bargeId: string;
  vslId: string;
  targetUnits: number;
  durationHours: number;
  nowEpochMs: number;
}

export interface BargeTransferResultV1 {
  ok: boolean;
  code: string;
  xferId: string;
  deliveredUnits: number;
  remainingBargeUnits: number;
  pumpFeeInAccCcy: number;
}

export const DEFAULT_BUNKER_BARGES_V1: Record<string, BargeTankAssetV1> = {
  BRG_KDL_01: {
    bargeId: 'BRG_KDL_01',
    bargeName: 'Barge Saurashtra 1',
    trmlCode: 'INKDL',
    grade: 'VLSFO_05',
    capacityUnits: 2500,
    loadedUnits: 1800,
    flowRateUnitsPerHour: 250,
    pumpFeeMicrosPerHour: 850_000,
    ccy: 'USD',
    statusCode: 'STANDBY',
  },
  BRG_PUS_01: {
    bargeId: 'BRG_PUS_01',
    bargeName: 'Barge Haeundae 2',
    trmlCode: 'KRPUS',
    grade: 'MGO_01',
    capacityUnits: 1800,
    loadedUnits: 1400,
    flowRateUnitsPerHour: 200,
    pumpFeeMicrosPerHour: 920_000,
    ccy: 'EUR',
    statusCode: 'STANDBY',
  },
  BRG_JEA_01: {
    bargeId: 'BRG_JEA_01',
    bargeName: 'Barge Jebel Cryo 1',
    trmlCode: 'AEJEA',
    grade: 'LNG_CRYO',
    capacityUnits: 2200,
    loadedUnits: 1650,
    flowRateUnitsPerHour: 220,
    pumpFeeMicrosPerHour: 1_050_000,
    ccy: 'SGD',
    statusCode: 'STANDBY',
  },
};

const bargeTransfersByStore = new WeakMap<TrmlStoreSnapshot, BargeTransferResultV1[]>();

export function getBargeTransfersV1(store: TrmlStoreSnapshot): BargeTransferResultV1[] {
  let list = bargeTransfersByStore.get(store);
  if (!list) {
    list = [];
    bargeTransfersByStore.set(store, list);
  }
  return list;
}

export function computeMaxPumpableUnitsV1(
  barge: BargeTankAssetV1,
  durationHours: number
): number {
  if (!Number.isFinite(durationHours) || durationHours <= 0) return 0;
  const byFlow = Math.round(barge.flowRateUnitsPerHour * durationHours);
  return Math.max(0, Math.min(barge.loadedUnits, byFlow));
}

export function dispatchBargeFuelTransferV1(
  store: TrmlStoreSnapshot,
  input: BargeTransferInputV1,
  barges: Record<string, BargeTankAssetV1> = DEFAULT_BUNKER_BARGES_V1
): BargeTransferResultV1 {
  const vsl = store.vessels[input.vslId];
  if (!vsl) {
    return {
      ok: false,
      code: 'VESSEL_NOT_FOUND',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: 0,
      pumpFeeInAccCcy: 0,
    };
  }

  if (vsl.phase === 'HELD') {
    return {
      ok: false,
      code: 'VESSEL_QUARANTINED',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: 0,
      pumpFeeInAccCcy: 0,
    };
  }

  if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') {
    return {
      ok: false,
      code: 'VESSEL_CLOSED',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: 0,
      pumpFeeInAccCcy: 0,
    };
  }

  const barge = Object.prototype.hasOwnProperty.call(barges, input.bargeId)
    ? barges[input.bargeId]
    : undefined;

  if (!barge) {
    return {
      ok: false,
      code: 'BARGE_NOT_FOUND',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: 0,
      pumpFeeInAccCcy: 0,
    };
  }

  if (barge.statusCode === 'MAINTENANCE') {
    return {
      ok: false,
      code: 'BARGE_IN_MAINTENANCE',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: barge.loadedUnits,
      pumpFeeInAccCcy: 0,
    };
  }

  if (barge.trmlCode !== vsl.trmlCode) {
    return {
      ok: false,
      code: 'BARGE_TERMINAL_MISMATCH',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: barge.loadedUnits,
      pumpFeeInAccCcy: 0,
    };
  }

  if (!Number.isFinite(input.targetUnits) || input.targetUnits <= 0 || !Number.isFinite(input.durationHours) || input.durationHours <= 0) {
    return {
      ok: false,
      code: 'INVALID_TRANSFER_PARAMS',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: barge.loadedUnits,
      pumpFeeInAccCcy: 0,
    };
  }

  const history = getBargeTransfersV1(store);
  if (history.some((h) => h.xferId === input.xferId)) {
    return {
      ok: false,
      code: 'DUPLICATE_TRANSFER_ID',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: barge.loadedUnits,
      pumpFeeInAccCcy: 0,
    };
  }

  const maxByWindow = computeMaxPumpableUnitsV1(barge, input.durationHours);
  const deliveredUnits = Math.min(barge.loadedUnits, maxByWindow, Math.round(input.targetUnits));

  if (deliveredUnits <= 0) {
    return {
      ok: false,
      code: 'ZERO_DELIVERABLE_UNITS',
      xferId: input.xferId,
      deliveredUnits: 0,
      remainingBargeUnits: barge.loadedUnits,
      pumpFeeInAccCcy: 0,
    };
  }

  const billableHours = Math.max(1, Math.ceil(deliveredUnits / Math.max(1, barge.flowRateUnitsPerHour)));
  const rawFee = billableHours * barge.pumpFeeMicrosPerHour;
  const pumpFeeInAccCcy = convertPortMicrosV1(rawFee, barge.ccy, vsl.accCcy);

  barge.loadedUnits -= deliveredUnits;
  vsl.bnkrFeeMicros += pumpFeeInAccCcy;
  if (vsl.phase === 'BERTHED') {
    vsl.phase = 'BUNKERING';
  }

  const result: BargeTransferResultV1 = {
    ok: true,
    code: 'BARGE_DISPATCHED',
    xferId: input.xferId,
    deliveredUnits,
    remainingBargeUnits: barge.loadedUnits,
    pumpFeeInAccCcy,
  };

  history.push(result);
  appendTerminalJournalV1(store, {
    kindTag: 'BNKR_DRAW_V1',
    entityId: input.xferId,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: pumpFeeInAccCcy,
    tsEpochMs: input.nowEpochMs,
    payloadJson: JSON.stringify({
      bargeId: barge.bargeId,
      deliveredUnits,
      remainingBargeUnits: barge.loadedUnits,
      pumpFeeInAccCcy,
    }),
  });

  return result;
}