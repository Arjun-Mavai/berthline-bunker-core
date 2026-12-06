import {
  TurnaroundHolidayRuleV1,
  isRecurringHolidayEntryValidV1,
} from '@/lib/turnaround/turnaround-clock-v1';

export interface HolidayRuleValidationReportV1 {
  trmlCode: string;
  valid: boolean;
  invalidEntries: string[];
  rateIssues: string[];
}

export function validateTurnaroundRuleV1(rule: TurnaroundHolidayRuleV1): HolidayRuleValidationReportV1 {
  const invalidEntries: string[] = [];
  const rateIssues: string[] = [];

  for (const entry of rule.fixedDates) {
    if (typeof entry !== 'string' || !entry.trim()) {
      invalidEntries.push(String(entry));
      continue;
    }
    if (entry.startsWith('--')) {
      if (!isRecurringHolidayEntryValidV1(entry)) {
        invalidEntries.push(entry);
      }
      continue;
    }
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(entry);
    if (!isoMatch) {
      invalidEntries.push(entry);
      continue;
    }
    const mm = Number(isoMatch[2]);
    const dd = Number(isoMatch[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
      invalidEntries.push(entry);
    }
  }

  if (rule.graceDays < 0 || !Number.isFinite(rule.graceDays)) {
    rateIssues.push('INVALID_GRACE_DAYS');
  }
  if (rule.tier1RateMicros < 0 || rule.tier2RateMicros < 0) {
    rateIssues.push('NEGATIVE_TIER_RATE');
  }
  if (rule.tier2AfterBillableDays < 0) {
    rateIssues.push('NEGATIVE_TIER_THRESHOLD');
  }

  return {
    trmlCode: rule.trmlCode,
    valid: invalidEntries.length === 0 && rateIssues.length === 0,
    invalidEntries,
    rateIssues,
  };
}