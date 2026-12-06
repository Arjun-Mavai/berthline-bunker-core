import {
  BnkrDrawRec,
  BnkrPoolRec,
  FuelGradeCode,
  PortCcyCode,
  TrmlStoreSnapshot,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';
import { getPoolRemainingUnitsV1 } from '@/lib/bunker/bunker-pool-ledger';
import { quoteBunkerBatchPriceV1 } from '@/lib/bunker/bunker-price-curve';

export interface PoolUtilizationRowV1 {
  poolId: string;
  trmlCode: string;
  grade: FuelGradeCode;
  availUnits: number;
  reservedUnits: number;
  remainingUnits: number;
  utilizationBps: number;
  drawCount: number;
  totalGrantedUnits: number;
  totalCostMicros: number;
  estimatedQuotedMicros: number;
}

export interface VesselBunkerSummaryV1 {
  vslId: string;
  accCcy: PortCcyCode;
  recordedBnkrFeeMicros: number;
  summedDrawCostMicros: number;
  feeDriftMicros: number;
  drawCount: number;
  totalUnitsDrawn: number;
  byGradeUnits: Record<FuelGradeCode, number>;
}

export interface BunkerAuditReportV1 {
  reportCcy: PortCcyCode;
  pools: PoolUtilizationRowV1[];
  vessels: VesselBunkerSummaryV1[];
  totalPortfolioCostInReportCcy: number;
  totalRemainingPoolUnits: number;
  driftDetectedCount: number;
}

export function computePoolUtilizationRowsV1(
  store: TrmlStoreSnapshot,
  reportCcy: PortCcyCode
): PoolUtilizationRowV1[] {
  const poolList: BnkrPoolRec[] = Object.values(store.pools);
  const rows: PoolUtilizationRowV1[] = [];

  for (const pool of poolList) {
    const matchingDraws: BnkrDrawRec[] = store.draws.filter((d) => d.poolId === pool.poolId);
    let totalGrantedUnits = 0;
    let totalCostMicros = 0;
    for (const drw of matchingDraws) {
      totalGrantedUnits += drw.grantedUnits;
      totalCostMicros += drw.costMicros;
    }

    const remainingUnits = getPoolRemainingUnitsV1(pool);
    const utilizationBps =
      pool.availUnits > 0
        ? Math.min(10_000, Math.round((pool.reservedUnits * 10_000) / pool.availUnits))
        : 0;
    const quote = quoteBunkerBatchPriceV1(pool.grade, Math.max(1, remainingUnits), reportCcy);

    rows.push({
      poolId: pool.poolId,
      trmlCode: pool.trmlCode,
      grade: pool.grade,
      availUnits: pool.availUnits,
      reservedUnits: pool.reservedUnits,
      remainingUnits,
      utilizationBps,
      drawCount: matchingDraws.length,
      totalGrantedUnits,
      totalCostMicros,
      estimatedQuotedMicros: quote.quotedMicros,
    });
  }

  return rows;
}

export function computeVesselBunkerSummariesV1(
  store: TrmlStoreSnapshot,
  reportCcy: PortCcyCode
): VesselBunkerSummaryV1[] {
  const summaries: VesselBunkerSummaryV1[] = [];

  for (const vsl of Object.values(store.vessels)) {
    const vslDraws = store.draws.filter((d) => d.vslId === vsl.vslId);
    const byGradeUnits: Record<FuelGradeCode, number> = {
      VLSFO_05: 0,
      MGO_01: 0,
      LNG_CRYO: 0,
      BIO_B30: 0,
    };

    let summedInAcc = 0;
    let totalUnitsDrawn = 0;
    for (const d of vslDraws) {
      totalUnitsDrawn += d.grantedUnits;
      byGradeUnits[d.grade] = (byGradeUnits[d.grade] || 0) + d.grantedUnits;
      summedInAcc += convertPortMicrosV1(d.costMicros, store.vessels[d.vslId]?.accCcy || 'USD', vsl.accCcy);
    }

    const feeDriftMicros = vsl.bnkrFeeMicros - summedInAcc;
    summaries.push({
      vslId: vsl.vslId,
      accCcy: vsl.accCcy,
      recordedBnkrFeeMicros: vsl.bnkrFeeMicros,
      summedDrawCostMicros: summedInAcc,
      feeDriftMicros,
      drawCount: vslDraws.length,
      totalUnitsDrawn,
      byGradeUnits,
    });
  }

  return summaries.map((item) => ({
    ...item,
    recordedBnkrFeeMicros: convertPortMicrosV1(item.recordedBnkrFeeMicros, item.accCcy, reportCcy),
    summedDrawCostMicros: convertPortMicrosV1(item.summedDrawCostMicros, item.accCcy, reportCcy),
    feeDriftMicros: convertPortMicrosV1(item.feeDriftMicros, item.accCcy, reportCcy),
    accCcy: reportCcy,
  }));
}

export function buildBunkerAuditReportV1(
  store: TrmlStoreSnapshot,
  reportCcy: PortCcyCode
): BunkerAuditReportV1 {
  const pools = computePoolUtilizationRowsV1(store, reportCcy);
  const vessels = computeVesselBunkerSummariesV1(store, reportCcy);

  let totalPortfolioCostInReportCcy = 0;
  let totalRemainingPoolUnits = 0;
  for (const p of pools) {
    totalRemainingPoolUnits += p.remainingUnits;
    const poolObj = store.pools[p.poolId];
    const baseCcy = poolObj ? store.vessels[store.draws.find((d) => d.poolId === p.poolId)?.vslId || '']?.accCcy || 'USD' : 'USD';
    totalPortfolioCostInReportCcy += convertPortMicrosV1(p.totalCostMicros, baseCcy, reportCcy);
  }

  const driftDetectedCount = vessels.filter((v) => v.feeDriftMicros !== 0).length;

  return {
    reportCcy,
    pools,
    vessels,
    totalPortfolioCostInReportCcy,
    totalRemainingPoolUnits,
    driftDetectedCount,
  };
}