import { PortCcyCode, TrmlStoreSnapshot, convertPortMicrosV1 } from '@/lib/store/terminal-state-store';
import { reconcileVesselTariffsV1 } from '@/lib/settlement/port-tariff-reconciler';
import { buildVesselAgingBucketsV1 } from '@/lib/settlement/vessel-aging-bucket';
import { verifyTerminalJournalChainV1 } from '@/lib/audit/journal-chain-verifier';

export interface TerminalVesselLedgerLineV1 {
  vslId: string;
  trmlCode: string;
  phase: string;
  accCcy: PortCcyCode;
  reportCcy: PortCcyCode;
  grossTariffInReportCcy: number;
  bunkerFeeInReportCcy: number;
  activeNoteCreditInReportCcy: number;
  netDueInReportCcy: number;
  agingBucket: string;
}

export interface TerminalLedgerExportPayloadV1 {
  reportCcy: PortCcyCode;
  generatedAtEpochMs: number;
  journalChainValid: boolean;
  journalEntryCount: number;
  lines: TerminalVesselLedgerLineV1[];
  totalGrossInReportCcy: number;
  totalBunkerFeeInReportCcy: number;
  totalCreditsInReportCcy: number;
  totalNetDueInReportCcy: number;
}

export function buildTerminalLedgerExportV1(
  store: TrmlStoreSnapshot,
  reportCcy: PortCcyCode,
  asOfEpochMs: number
): TerminalLedgerExportPayloadV1 {
  const reconcileRows = reconcileVesselTariffsV1(store, undefined, asOfEpochMs);
  const agingRows = buildVesselAgingBucketsV1(store, asOfEpochMs, reportCcy);
  const chainReport = verifyTerminalJournalChainV1(store, undefined, reportCcy);

  const agingByVessel = new Map<string, string>();
  for (const ag of agingRows) {
    agingByVessel.set(ag.vslId, ag.bucketTag);
  }

  const lines: TerminalVesselLedgerLineV1[] = [];
  let totalGrossInReportCcy = 0;
  let totalBunkerFeeInReportCcy = 0;
  let totalCreditsInReportCcy = 0;
  let totalNetDueInReportCcy = 0;

  for (const rec of reconcileRows) {
    const vsl = store.vessels[rec.vslId];
    if (!vsl) continue;

    const grossInReport = convertPortMicrosV1(vsl.trfGrossMicros, vsl.accCcy, reportCcy);
    const bunkerInReport = convertPortMicrosV1(vsl.bnkrFeeMicros, vsl.accCcy, reportCcy);
    const creditInReport = convertPortMicrosV1(rec.liveNoteCreditMicros, vsl.accCcy, reportCcy);
    const netDueInReport = Math.max(0, grossInReport + bunkerInReport - creditInReport);

    totalGrossInReportCcy += grossInReport;
    totalBunkerFeeInReportCcy += bunkerInReport;
    totalCreditsInReportCcy += creditInReport;
    totalNetDueInReportCcy += netDueInReport;

    lines.push({
      vslId: vsl.vslId,
      trmlCode: vsl.trmlCode,
      phase: vsl.phase,
      accCcy: vsl.accCcy,
      reportCcy,
      grossTariffInReportCcy: grossInReport,
      bunkerFeeInReportCcy: bunkerInReport,
      activeNoteCreditInReportCcy: creditInReport,
      netDueInReportCcy: netDueInReport,
      agingBucket: agingByVessel.get(vsl.vslId) || 'SETTLED_OR_CLOSED',
    });
  }

  return {
    reportCcy,
    generatedAtEpochMs: asOfEpochMs,
    journalChainValid: chainReport.valid,
    journalEntryCount: chainReport.totalEntries,
    lines,
    totalGrossInReportCcy,
    totalBunkerFeeInReportCcy,
    totalCreditsInReportCcy,
    totalNetDueInReportCcy,
  };
}