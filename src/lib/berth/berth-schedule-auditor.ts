import { TrmlStoreSnapshot, VslBerthRec } from '@/lib/store/terminal-state-store';
import { BERTH_MAX_LO_BY_CODE } from '@/lib/berth/berth-slot-engine';
import { BerthConflictItemV1, scanBerthConflictsV1 } from '@/lib/berth/berth-conflict-checker';

export interface BerthCapacityViolationV1 {
  vslId: string;
  brthCode: string;
  issue: 'UNKNOWN_BERTH_CODE' | 'LO_LIMIT_EXCEEDED' | 'DRAFT_LIMIT_EXCEEDED' | 'INVALID_WINDOW';
  actualValue: number;
  limitValue: number;
}

export interface BerthScheduleAuditV1 {
  totalVesselsChecked: number;
  activeVesselsCount: number;
  quarantinedVesselsCount: number;
  conflicts: BerthConflictItemV1[];
  violations: BerthCapacityViolationV1[];
  healthy: boolean;
}

export function auditBerthScheduleV1(store: TrmlStoreSnapshot): BerthScheduleAuditV1 {
  const allVessels: VslBerthRec[] = Object.values(store.vessels);
  const activeVessels = allVessels.filter((v) => v.phase !== 'CANCELLED' && v.phase !== 'SETTLED');
  const quarantinedVessels = allVessels.filter((v) => v.phase === 'HELD');
  const conflicts = scanBerthConflictsV1(store);
  const violations: BerthCapacityViolationV1[] = [];

  for (const vsl of activeVessels) {
    if (vsl.etdEpochMs <= vsl.arrEpochMs) {
      violations.push({
        vslId: vsl.vslId,
        brthCode: vsl.brthCode,
        issue: 'INVALID_WINDOW',
        actualValue: vsl.etdEpochMs - vsl.arrEpochMs,
        limitValue: 1,
      });
    }

    const cap = BERTH_MAX_LO_BY_CODE[vsl.brthCode];
    if (!cap) {
      violations.push({
        vslId: vsl.vslId,
        brthCode: vsl.brthCode,
        issue: 'UNKNOWN_BERTH_CODE',
        actualValue: 0,
        limitValue: 0,
      });
      continue;
    }

    if (vsl.loMeters > cap.maxLo) {
      violations.push({
        vslId: vsl.vslId,
        brthCode: vsl.brthCode,
        issue: 'LO_LIMIT_EXCEEDED',
        actualValue: vsl.loMeters,
        limitValue: cap.maxLo,
      });
    }

    if (vsl.draftMeters > cap.maxDraft) {
      violations.push({
        vslId: vsl.vslId,
        brthCode: vsl.brthCode,
        issue: 'DRAFT_LIMIT_EXCEEDED',
        actualValue: vsl.draftMeters,
        limitValue: cap.maxDraft,
      });
    }
  }

  return {
    totalVesselsChecked: allVessels.length,
    activeVesselsCount: activeVessels.length,
    quarantinedVesselsCount: quarantinedVessels.length,
    conflicts,
    violations,
    healthy: conflicts.length === 0 && violations.length === 0,
  };
}