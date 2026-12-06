export const TURNAROUND_MAX_SPAN_DAYS = 3660;

export interface TurnaroundHolidayRuleV1 {
  trmlCode: string;
  fixedDates: string[]; // 'YYYY-MM-DD' or '--MM-DD'
  weekendExempt: boolean;
  graceDays: number;
  tier1RateMicros: number;
  tier2RateMicros: number;
  tier2AfterBillableDays: number;
}

export const DEFAULT_TERMINAL_HOLIDAYS_V1: Record<string, TurnaroundHolidayRuleV1> = {
  INKDL: {
    trmlCode: 'INKDL',
    fixedDates: ['--01-26', '--08-15', '--10-02', '--12-25'],
    weekendExempt: true,
    graceDays: 3,
    tier1RateMicros: 450_000,
    tier2RateMicros: 780_000,
    tier2AfterBillableDays: 5,
  },
  KRPUS: {
    trmlCode: 'KRPUS',
    fixedDates: ['--01-01', '--03-01', '--08-15', '--10-03'],
    weekendExempt: true,
    graceDays: 3,
    tier1RateMicros: 500_000,
    tier2RateMicros: 820_000,
    tier2AfterBillableDays: 5,
  },
  AEJEA: {
    trmlCode: 'AEJEA',
    fixedDates: ['--01-01', '--12-02', '--12-25'],
    weekendExempt: false,
    graceDays: 2,
    tier1RateMicros: 420_000,
    tier2RateMicros: 710_000,
    tier2AfterBillableDays: 4,
  },
  NLRTM: {
    trmlCode: 'NLRTM',
    fixedDates: ['--01-01', '--04-27', '--12-25', '--12-26'],
    weekendExempt: true,
    graceDays: 3,
    tier1RateMicros: 520_000,
    tier2RateMicros: 890_000,
    tier2AfterBillableDays: 5,
  },
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function formatUtcDateIsoV1(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isLeapYearUtcV1(year: number): boolean {
  if (year % 400 === 0) return true;
  if (year % 100 === 0) return false;
  return year % 4 === 0;
}

export function isRecurringHolidayEntryValidV1(entry: string): boolean {
  const match = /^--(\d{2})-(\d{2})$/.exec(entry);
  if (!match) return false;
  const mm = Number(match[1]);
  const dd = Number(match[2]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  const maxByMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dd <= maxByMonth[mm - 1];
}

export function isDateHolidayForRuleV1(epochMs: number, rule: TurnaroundHolidayRuleV1): boolean {
  const iso = formatUtcDateIsoV1(epochMs);
  const mmddSuffix = iso.slice(-5); // '-MM-DD'
  const d = new Date(epochMs);
  const isLeap = isLeapYearUtcV1(d.getUTCFullYear());

  for (const rawEntry of rule.fixedDates) {
    if (rawEntry === iso) return true;
    if (rawEntry.startsWith('--')) {
      if (!isRecurringHolidayEntryValidV1(rawEntry)) continue;
      if (rawEntry === '--02-29' && !isLeap) continue;
      if (iso.endsWith(rawEntry.slice(1))) return true; // '--01-26' -> endsWith '-01-26'
    }
    if (mmddSuffix === `-${rawEntry}`) return true;
  }
  return false;
}

export interface TurnaroundCalcResultV1 {
  totalStayDays: number;
  exemptDays: number;
  graceDaysUsed: number;
  billableDays: number;
  demurrageMicros: number;
}

export function calcTurnaroundDemurrageV1(
  arrEpochMs: number,
  etdEpochMs: number,
  rule: TurnaroundHolidayRuleV1
): TurnaroundCalcResultV1 {
  if (!Number.isFinite(arrEpochMs) || !Number.isFinite(etdEpochMs)) {
    throw new Error('INVALID_EPOCH_INPUT');
  }
  if (etdEpochMs <= arrEpochMs) {
    return {
      totalStayDays: 0,
      exemptDays: 0,
      graceDaysUsed: 0,
      billableDays: 0,
      demurrageMicros: 0,
    };
  }
  const spanDays = (etdEpochMs - arrEpochMs) / DAY_MS;
  if (spanDays > TURNAROUND_MAX_SPAN_DAYS) {
    throw new RangeError('SPAN_EXCEEDS_3660_DAYS');
  }

  const fullDays = Math.ceil(spanDays);
  let exemptDays = 0;
  let graceDaysUsed = 0;
  let billableDays = 0;
  let demurrageMicros = 0;

  for (let idx = 0; idx < fullDays; idx += 1) {
    const dayStart = arrEpochMs + idx * DAY_MS;
    const dayObj = new Date(dayStart);
    const dow = dayObj.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    const isHoliday = isDateHolidayForRuleV1(dayStart, rule);

    if ((rule.weekendExempt && isWeekend) || isHoliday) {
      exemptDays += 1;
      continue;
    }

    if (graceDaysUsed < rule.graceDays) {
      graceDaysUsed += 1;
      continue;
    }

    billableDays += 1;
    const rate =
      billableDays > rule.tier2AfterBillableDays ? rule.tier2RateMicros : rule.tier1RateMicros;
    demurrageMicros += rate;
  }

  return {
    totalStayDays: fullDays,
    exemptDays,
    graceDaysUsed,
    billableDays,
    demurrageMicros,
  };
}