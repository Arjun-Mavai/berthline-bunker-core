import {
  PortCcyCode,
  TrmlStoreSnapshot,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import {
  OperatorGuaranteeRecV1,
  evalOperatorCollateralMatrixV1,
} from '@/lib/settlement/collateral-cover-matrix';

export interface CollateralStressScenarioV1 {
  scenarioCode: string;
  extraHaircutBps: number;
  fxShockBps: number; // e.g. -1500 means -15% currency drop vs reportCcy
}

export interface StressedOperatorRowV1 {
  opId: string;
  baselineStatus: string;
  stressedExposureMicros: number;
  stressedCollateralMicros: number;
  stressedDeficitMicros: number;
  stressedStatus: 'COVERED' | 'TIGHT' | 'DEFICIT' | 'NO_COLLATERAL';
  breachedAfterShock: boolean;
}

export interface CollateralStressReportV1 {
  scenarioCode: string;
  reportCcy: PortCcyCode;
  rows: StressedOperatorRowV1[];
  totalStressedDeficitMicros: number;
  newlyBreachedOperators: string[];
}

export function runCollateralStressTestV1(
  store: TrmlStoreSnapshot,
  opByVessel: Record<string, string>,
  instruments: OperatorGuaranteeRecV1[],
  reportCcy: PortCcyCode,
  scenario: CollateralStressScenarioV1
): CollateralStressReportV1 {
  const baselineRows = evalOperatorCollateralMatrixV1(store, opByVessel, instruments, reportCcy);
  const shockFactor = Math.max(0, 1 + scenario.fxShockBps / 10_000);
  const extraHaircut = Math.max(0, Math.min(9000, Math.round(scenario.extraHaircutBps)));

  const stressedCollByOp: Record<string, number> = {};
  for (const inst of instruments) {
    if (!inst.active || inst.faceMicros <= 0) continue;
    const baseConverted = convertPortMicrosV1(inst.faceMicros, inst.ccy, reportCcy);
    const totalHaircutBps = Math.min(9500, Math.max(0, Math.round(inst.haircutBps)) + extraHaircut);
    const afterHaircut = Math.round((baseConverted * (10_000 - totalHaircutBps)) / 10_000);
    const afterShock = Math.max(0, Math.round(afterHaircut * shockFactor));
    stressedCollByOp[inst.opId] = (stressedCollByOp[inst.opId] || 0) + afterShock;
  }

  const rows: StressedOperatorRowV1[] = [];
  let totalStressedDeficitMicros = 0;
  const newlyBreachedOperators: string[] = [];

  for (const base of baselineRows) {
    const stressedExposureMicros = base.exposureMicros;
    const stressedCollateralMicros = stressedCollByOp[base.opId] || 0;
    const diff = stressedCollateralMicros - stressedExposureMicros;
    const stressedDeficitMicros = diff < 0 ? Math.abs(diff) : 0;
    totalStressedDeficitMicros += stressedDeficitMicros;

    let ratio = 99999;
    if (stressedExposureMicros > 0) {
      ratio = Math.min(99999, Number((stressedCollateralMicros / stressedExposureMicros).toFixed(4)));
    }

    let stressedStatus: StressedOperatorRowV1['stressedStatus'] = 'COVERED';
    if (stressedCollateralMicros <= 0 && stressedExposureMicros > 0) {
      stressedStatus = 'NO_COLLATERAL';
    } else if (stressedDeficitMicros > 0) {
      stressedStatus = 'DEFICIT';
    } else if (stressedExposureMicros > 0 && ratio < 1.15) {
      stressedStatus = 'TIGHT';
    }

    const breachedAfterShock =
      base.statusTag === 'COVERED' && (stressedStatus === 'DEFICIT' || stressedStatus === 'NO_COLLATERAL');
    if (breachedAfterShock) {
      newlyBreachedOperators.push(base.opId);
    }

    rows.push({
      opId: base.opId,
      baselineStatus: base.statusTag,
      stressedExposureMicros,
      stressedCollateralMicros,
      stressedDeficitMicros,
      stressedStatus,
      breachedAfterShock,
    });
  }

  return {
    scenarioCode: scenario.scenarioCode,
    reportCcy,
    rows,
    totalStressedDeficitMicros,
    newlyBreachedOperators,
  };
}