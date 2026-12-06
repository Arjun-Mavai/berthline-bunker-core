import {
  CrnTelemetrySample,
  TrmlStoreSnapshot,
  appendTerminalJournalV1,
} from '@/lib/store/terminal-state-store';
import { lockVesselQuarantineV1 } from '@/lib/berth/berth-conflict-checker';

export interface TelemetryIngestResultV1 {
  accepted: boolean;
  code: string;
  breachCount: number;
  quarantined: boolean;
}

export function ingestCraneTelemetryV1(
  store: TrmlStoreSnapshot,
  samples: CrnTelemetrySample[]
): TelemetryIngestResultV1 {
  if (!Array.isArray(samples) || samples.length === 0) {
    return { accepted: false, code: 'EMPTY_SAMPLES', breachCount: 0, quarantined: false };
  }

  let breachCount = 0;
  let criticalHit = false;
  let primaryVslId = samples[0].vslId;
  let latestTs = samples[0].tsEpochMs;

  for (const s of samples) {
    if (s.tsEpochMs > latestTs) latestTs = s.tsEpochMs;
    const tempBreach = s.tempCelsius > s.maxSafeCelsius;
    const windBreach = s.windKnots > s.maxSafeWindKnots;
    if (tempBreach || windBreach || s.sevCode === 'CRITICAL') {
      breachCount += 1;
    }
    if (s.sevCode === 'CRITICAL') {
      criticalHit = true;
    }
    store.samples.push(s);
  }

  const vsl = store.vessels[primaryVslId];
  appendTerminalJournalV1(store, {
    kindTag: 'CRN_TELEM_V1',
    entityId: samples[0].smplId,
    vslId: primaryVslId,
    ccy: vsl ? vsl.accCcy : 'USD',
    amtMicros: 0,
    tsEpochMs: latestTs,
    payloadJson: JSON.stringify({ sampleCount: samples.length, breachCount, criticalHit }),
  });

  let quarantined = false;
  if (criticalHit || breachCount >= 2) {
    const lockRes = lockVesselQuarantineV1(store, primaryVslId, 'CRN_EXCURSION_LOCK', latestTs);
    quarantined = lockRes.ok;
  }

  return {
    accepted: true,
    code: quarantined ? 'QUARANTINED' : 'RECORDED',
    breachCount,
    quarantined,
  };
}