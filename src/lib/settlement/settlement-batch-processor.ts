import {
  PortCcyCode,
  TrmlStoreSnapshot,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import {
  ClearingWaterfallResultV1,
  SettlementPaymentLegV1,
  runClearingWaterfallV1,
} from '@/lib/settlement/clearing-waterfall-engine';
import { reconcileVesselTariffsV1 } from '@/lib/settlement/port-tariff-reconciler';

export interface SettlementBatchItemInputV1 {
  vslId: string;
  legs: SettlementPaymentLegV1[];
  settleIfCleared?: boolean;
}

export interface SettlementBatchOutcomeRowV1 {
  vslId: string;
  ok: boolean;
  errorCode?: string;
  waterfall?: ClearingWaterfallResultV1;
  settledNow?: boolean;
}

export interface SettlementBatchSummaryV1 {
  reportCcy: PortCcyCode;
  processedCount: number;
  failedCount: number;
  totalRemainingInReportCcy: number;
  totalOverpaidInReportCcy: number;
  totalSpreadMarginInReportCcy: number;
  results: SettlementBatchOutcomeRowV1[];
}

export function runSettlementBatchV1(
  store: TrmlStoreSnapshot,
  items: SettlementBatchItemInputV1[],
  reportCcy: PortCcyCode,
  nowEpochMs: number
): SettlementBatchSummaryV1 {
  const results: SettlementBatchOutcomeRowV1[] = [];
  let processedCount = 0;
  let failedCount = 0;
  let totalRemainingInReportCcy = 0;
  let totalOverpaidInReportCcy = 0;
  let totalSpreadMarginInReportCcy = 0;

  for (const item of items) {
    const vsl = store.vessels[item.vslId];
    if (!vsl) {
      failedCount += 1;
      results.push({ vslId: item.vslId, ok: false, errorCode: 'VESSEL_NOT_FOUND' });
      continue;
    }

    const waterfall = runClearingWaterfallV1(store, item.vslId, item.legs, nowEpochMs);
    let settledNow = false;

    if (item.settleIfCleared && waterfall.remainingBalanceMicros === 0 && vsl.phase !== 'HELD') {
      vsl.phase = 'SETTLED';
      settledNow = true;
    }

    totalRemainingInReportCcy += convertPortMicrosV1(
      waterfall.remainingBalanceMicros,
      waterfall.accCcy,
      reportCcy
    );
    totalOverpaidInReportCcy += convertPortMicrosV1(
      waterfall.overpaidMicros,
      waterfall.accCcy,
      reportCcy
    );
    totalSpreadMarginInReportCcy += convertPortMicrosV1(
      waterfall.fxSpreadMarginMicros,
      waterfall.accCcy,
      reportCcy
    );

    processedCount += 1;
    results.push({
      vslId: item.vslId,
      ok: true,
      waterfall,
      settledNow,
    });
  }

  reconcileVesselTariffsV1(store, items.map((i) => i.vslId));

  return {
    reportCcy,
    processedCount,
    failedCount,
    totalRemainingInReportCcy,
    totalOverpaidInReportCcy,
    totalSpreadMarginInReportCcy,
    results,
  };
}