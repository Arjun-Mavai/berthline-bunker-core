import {
  PortCcyCode,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import { overlapsBerthWindowV1 } from '@/lib/berth/berth-slot-engine';

export type TugServiceKindV1 = 'ARRIVAL_ASSIST' | 'SHIFTING_ASSIST' | 'DEPARTURE_ASSIST' | 'ESCORT_STANDBY';

export interface TugAssetRecV1 {
  tugId: string;
  tugName: string;
  trmlCode: string;
  bollardPullTons: number;
  hourlyRateMicros: number;
  ccy: PortCcyCode;
  outOfService?: boolean;
}

export interface TugAssignmentRecV1 {
  assignId: string;
  vslId: string;
  tugId: string;
  serviceKind: TugServiceKindV1;
  startEpochMs: number;
  endEpochMs: number;
  billableHours: number;
  feeInAccCcy: number;
  assignedEpochMs: number;
}

export interface TugScheduleRequestV1 {
  assignId: string;
  vslId: string;
  tugId: string;
  serviceKind: TugServiceKindV1;
  startEpochMs: number;
  endEpochMs: number;
  nowEpochMs: number;
}

export interface TugScheduleOutcomeV1 {
  ok: boolean;
  code: string;
  assignment?: TugAssignmentRecV1;
}

export const DEFAULT_TUG_FLEET_V1: Record<string, TugAssetRecV1> = {
  TUG_KDL_01: {
    tugId: 'TUG_KDL_01',
    tugName: 'MT Gulf Sentinel',
    trmlCode: 'INKDL',
    bollardPullTons: 65,
    hourlyRateMicros: 1_800_000,
    ccy: 'USD',
  },
  TUG_KDL_02: {
    tugId: 'TUG_KDL_02',
    tugName: 'MT Kutch Vanguard',
    trmlCode: 'INKDL',
    bollardPullTons: 80,
    hourlyRateMicros: 2_250_000,
    ccy: 'USD',
  },
  TUG_PUS_01: {
    tugId: 'TUG_PUS_01',
    tugName: 'MT Nakdong Star',
    trmlCode: 'KRPUS',
    bollardPullTons: 75,
    hourlyRateMicros: 1_950_000,
    ccy: 'EUR',
  },
  TUG_JEA_01: {
    tugId: 'TUG_JEA_01',
    tugName: 'MT Al Maktoum Tug',
    trmlCode: 'AEJEA',
    bollardPullTons: 70,
    hourlyRateMicros: 2_100_000,
    ccy: 'SGD',
  },
  TUG_RTM_01: {
    tugId: 'TUG_RTM_01',
    tugName: 'MT Scheldt Force',
    trmlCode: 'NLRTM',
    bollardPullTons: 90,
    hourlyRateMicros: 2_400_000,
    ccy: 'EUR',
  },
};

const tugAssignmentsByStore = new WeakMap<TrmlStoreSnapshot, TugAssignmentRecV1[]>();

export function getTugAssignmentsV1(store: TrmlStoreSnapshot): TugAssignmentRecV1[] {
  let list = tugAssignmentsByStore.get(store);
  if (!list) {
    list = [];
    tugAssignmentsByStore.set(store, list);
  }
  return list;
}

export function requiredBollardPullForVesselV1(loMeters: number, draftMeters: number): number {
  const sizeScore = loMeters * 0.2 + draftMeters * 2.5;
  if (sizeScore < 65) return 45;
  if (sizeScore < 85) return 65;
  if (sizeScore < 105) return 80;
  return 95;
}

export function computeBillableTugHoursV1(startEpochMs: number, endEpochMs: number): number {
  if (!Number.isFinite(startEpochMs) || !Number.isFinite(endEpochMs) || endEpochMs <= startEpochMs) {
    return 0;
  }
  const hourMs = 60 * 60 * 1000;
  const rawHours = (endEpochMs - startEpochMs) / hourMs;
  return Math.max(1, Math.ceil(rawHours));
}

export function scheduleTugAssistV1(
  store: TrmlStoreSnapshot,
  req: TugScheduleRequestV1,
  fleet: Record<string, TugAssetRecV1> = DEFAULT_TUG_FLEET_V1
): TugScheduleOutcomeV1 {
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

  const tug = Object.prototype.hasOwnProperty.call(fleet, req.tugId) ? fleet[req.tugId] : undefined;
  if (!tug) {
    return { ok: false, code: 'TUG_NOT_FOUND' };
  }
  if (tug.outOfService) {
    return { ok: false, code: 'TUG_OUT_OF_SERVICE' };
  }
  if (tug.trmlCode !== vsl.trmlCode) {
    return { ok: false, code: 'TERMINAL_MISMATCH' };
  }

  if (!Number.isFinite(req.startEpochMs) || !Number.isFinite(req.endEpochMs) || req.endEpochMs <= req.startEpochMs) {
    return { ok: false, code: 'INVALID_TUG_WINDOW' };
  }

  const minPull = requiredBollardPullForVesselV1(vsl.loMeters, vsl.draftMeters);
  if (tug.bollardPullTons < minPull) {
    return { ok: false, code: 'INSUFFICIENT_BOLLARD_PULL' };
  }

  const list = getTugAssignmentsV1(store);
  const dup = list.find((a) => a.assignId === req.assignId);
  if (dup) {
    return { ok: false, code: 'DUPLICATE_ASSIGNMENT_ID' };
  }

  for (const existing of list) {
    if (existing.tugId !== tug.tugId) continue;
    if (overlapsBerthWindowV1(req.startEpochMs, req.endEpochMs, existing.startEpochMs, existing.endEpochMs)) {
      return { ok: false, code: 'TUG_WINDOW_CONFLICT' };
    }
  }

  const billableHours = computeBillableTugHoursV1(req.startEpochMs, req.endEpochMs);
  const rawFeeInTugCcy = billableHours * tug.hourlyRateMicros;
  const feeInAccCcy = convertPortMicrosV1(rawFeeInTugCcy, tug.ccy, vsl.accCcy);

  const rec: TugAssignmentRecV1 = {
    assignId: req.assignId,
    vslId: vsl.vslId,
    tugId: tug.tugId,
    serviceKind: req.serviceKind,
    startEpochMs: req.startEpochMs,
    endEpochMs: req.endEpochMs,
    billableHours,
    feeInAccCcy,
    assignedEpochMs: req.nowEpochMs,
  };

  list.push(rec);
  vsl.trfGrossMicros += feeInAccCcy;

  appendTerminalJournalV1(store, {
    kindTag: 'BRTH_ALLOC_V1',
    entityId: rec.assignId,
    vslId: vsl.vslId,
    ccy: vsl.accCcy,
    amtMicros: feeInAccCcy,
    tsEpochMs: req.nowEpochMs,
    payloadJson: JSON.stringify({
      tugId: tug.tugId,
      serviceKind: req.serviceKind,
      billableHours,
      feeInAccCcy,
    }),
  });

  return { ok: true, code: 'SCHEDULED', assignment: rec };
}