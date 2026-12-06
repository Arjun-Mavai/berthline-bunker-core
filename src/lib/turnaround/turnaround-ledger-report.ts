import { PortCcyCode, TrmlStoreSnapshot, convertPortMicrosV1 } from '@/lib/store/terminal-state-store';
import {
  DEFAULT_TERMINAL_HOLIDAYS_V1,
  TurnaroundCalcResultV1,
  TurnaroundHolidayRuleV1,
  calcTurnaroundDemurrageV1,
} from '@/lib/turnaround/turnaround-clock-v1';

export interface VesselTurnaroundRowV1 {
  vslId: string;
  trmlCode: string;
  arrEpochMs: number;
  etdEpochMs: number;
  accCcy: PortCcyCode;
  reportCcy: PortCcyCode;
  calc: TurnaroundCalcResultV1;
  demurrageInReportCcy: number;
  telemetrySamplesCount: number;
  criticalExcursionsCount: number;
}

export interface TurnaroundReportSummaryV1 {
  reportCcy: PortCcyCode;
  rows: VesselTurnaroundRowV1[];
  totalDemurrageInReportCcy: number;
  totalBillableDays: number;
  totalExemptDays: number;
  totalCriticalExcursions: number;
}

export function resolveTerminalRuleV1(
  trmlCode: string,
  customRules?: Record<string, TurnaroundHolidayRuleV1>
): TurnaroundHolidayRuleV1 {
  if (customRules && Object.prototype.hasOwnProperty.call(customRules, trmlCode)) {
    return customRules[trmlCode];
  }
  if (Object.prototype.hasOwnProperty.call(DEFAULT_TERMINAL_HOLIDAYS_V1, trmlCode)) {
    return DEFAULT_TERMINAL_HOLIDAYS_V1[trmlCode];
  }
  return DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL;
}

export function buildTurnaroundLedgerReportV1(
  store: TrmlStoreSnapshot,
  reportCcy: PortCcyCode,
  customRules?: Record<string, TurnaroundHolidayRuleV1>
): TurnaroundReportSummaryV1 {
  const rows: VesselTurnaroundRowV1[] = [];
  let totalDemurrageInReportCcy = 0;
  let totalBillableDays = 0;
  let totalExemptDays = 0;
  let totalCriticalExcursions = 0;

  for (const vsl of Object.values(store.vessels)) {
    const rule = resolveTerminalRuleV1(vsl.trmlCode, customRules);
    const calc = calcTurnaroundDemurrageV1(vsl.arrEpochMs, vsl.etdEpochMs, rule);
    const demurrageInReportCcy = convertPortMicrosV1(calc.demurrageMicros, vsl.accCcy, reportCcy);

    const vslSamples = store.samples.filter((s) => s.vslId === vsl.vslId);
    const criticalExcursionsCount = vslSamples.filter(
      (s) => s.sevCode === 'CRITICAL' || s.tempCelsius > s.maxSafeCelsius || s.windKnots > s.maxSafeWindKnots
    ).length;

    totalDemurrageInReportCcy += demurrageInReportCcy;
    totalBillableDays += calc.billableDays;
    totalExemptDays += calc.exemptDays;
    totalCriticalExcursions += criticalExcursionsCount;

    rows.push({
      vslId: vsl.vslId,
      trmlCode: vsl.trmlCode,
      arrEpochMs: vsl.arrEpochMs,
      etdEpochMs: vsl.etdEpochMs,
      accCcy: vsl.accCcy,
      reportCcy,
      calc,
      demurrageInReportCcy,
      telemetrySamplesCount: vslSamples.length,
      criticalExcursionsCount,
    });
  }

  return {
    reportCcy,
    rows,
    totalDemurrageInReportCcy,
    totalBillableDays,
    totalExemptDays,
    totalCriticalExcursions,
  };
}