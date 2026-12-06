import {
  PortCcyCode,
  TrmlStoreSnapshot,
  VslManifestLine,
  appendTerminalJournalV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';

export interface BondedManifestAssessmentV1 {
  vslId: string;
  assessedInCcy: PortCcyCode;
  totalCargoValueMicros: number;
  estimatedDutyMicros: number;
  restrictedHsLines: string[];
  zeroQtyLines: string[];
  clearanceStatus: 'APPROVED' | 'CUSTOMS_HOLD' | 'REJECTED';
}

const RESTRICTED_HS_PREFIXES_V1 = ['9301', '9302', '2402', '2711.11'];

export function isRestrictedHsCodeV1(hsCode: string): boolean {
  const normalized = hsCode.trim();
  return RESTRICTED_HS_PREFIXES_V1.some((prefix) => normalized.startsWith(prefix));
}

export function evaluateBondedCargoLinesV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  lines: VslManifestLine[],
  dutyRateBps = 750,
  nowEpochMs = Date.now()
): BondedManifestAssessmentV1 {
  const vsl = store.vessels[vslId];
  const assessedInCcy: PortCcyCode = vsl ? vsl.accCcy : 'USD';

  if (!vsl) {
    return {
      vslId,
      assessedInCcy,
      totalCargoValueMicros: 0,
      estimatedDutyMicros: 0,
      restrictedHsLines: [],
      zeroQtyLines: [],
      clearanceStatus: 'REJECTED',
    };
  }

  let totalCargoValueMicros = 0;
  const restrictedHsLines: string[] = [];
  const zeroQtyLines: string[] = [];

  for (const line of lines) {
    if (!Number.isFinite(line.qtyUnits) || line.qtyUnits <= 0) {
      zeroQtyLines.push(line.lineNo);
    }
    if (isRestrictedHsCodeV1(line.hsCode)) {
      restrictedHsLines.push(line.lineNo);
    }
    const lineRawMicros = Math.max(0, Math.round(line.qtyUnits * line.unitValMicros));
    totalCargoValueMicros += convertPortMicrosV1(lineRawMicros, line.ccy, assessedInCcy);
  }

  const clampedBps = Math.max(0, Math.min(5000, Math.round(dutyRateBps)));
  const estimatedDutyMicros = Math.round((totalCargoValueMicros * clampedBps) / 10_000);

  let clearanceStatus: BondedManifestAssessmentV1['clearanceStatus'] = 'APPROVED';
  if (zeroQtyLines.length > 0) {
    clearanceStatus = 'REJECTED';
  } else if (restrictedHsLines.length > 0) {
    clearanceStatus = 'CUSTOMS_HOLD';
    if (vsl.phase !== 'SETTLED' && vsl.phase !== 'CANCELLED') {
      vsl.phase = 'HELD';
      vsl.holdTag = 'CUSTOMS_RESTRICTED_HS';
    }
  }

  appendTerminalJournalV1(store, {
    kindTag: clearanceStatus === 'CUSTOMS_HOLD' ? 'MNF_HOLD_V1' : 'MNF_REV_V1',
    entityId: `BOND_GATE:${vslId}:${nowEpochMs}`,
    vslId,
    ccy: assessedInCcy,
    amtMicros: estimatedDutyMicros,
    tsEpochMs: nowEpochMs,
    payloadJson: JSON.stringify({
      clearanceStatus,
      totalCargoValueMicros,
      estimatedDutyMicros,
      restrictedHsLines,
    }),
  });

  return {
    vslId,
    assessedInCcy,
    totalCargoValueMicros,
    estimatedDutyMicros,
    restrictedHsLines,
    zeroQtyLines,
    clearanceStatus,
  };
}