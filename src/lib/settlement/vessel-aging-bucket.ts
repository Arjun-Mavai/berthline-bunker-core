import {
  PortCcyCode,
  TrmlStoreSnapshot,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';

export interface VesselAgingEntryV1 {
  vslId: string;
  bucketTag: '0_15_DAYS' | '16_30_DAYS' | '31_60_DAYS' | '61_PLUS_DAYS';
  ageDays: number;
  amountInReportCcy: number;
}

export function buildVesselAgingBucketsV1(
  store: TrmlStoreSnapshot,
  reportEpochMs: number,
  reportCcy: PortCcyCode
): VesselAgingEntryV1[] {
  const dayMs = 24 * 60 * 60 * 1000;
  const out: VesselAgingEntryV1[] = [];

  for (const vsl of Object.values(store.vessels)) {
    if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') continue;
    if (vsl.arrEpochMs > reportEpochMs) continue;
    if (vsl.trfGrossMicros <= 0) continue;

    const ageDays = Math.max(0, Math.floor((reportEpochMs - vsl.arrEpochMs) / dayMs));
    let bucketTag: VesselAgingEntryV1['bucketTag'] = '61_PLUS_DAYS';
    if (ageDays <= 15) bucketTag = '0_15_DAYS';
    else if (ageDays <= 30) bucketTag = '16_30_DAYS';
    else if (ageDays <= 60) bucketTag = '31_60_DAYS';

    const amountInReportCcy = convertPortMicrosV1(vsl.trfGrossMicros, vsl.accCcy, reportCcy);
    out.push({
      vslId: vsl.vslId,
      bucketTag,
      ageDays,
      amountInReportCcy,
    });
  }

  return out;
}