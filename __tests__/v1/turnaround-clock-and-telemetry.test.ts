import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import {
  DEFAULT_TERMINAL_HOLIDAYS_V1,
  calcTurnaroundDemurrageV1,
  isDateHolidayForRuleV1,
} from '@/lib/turnaround/turnaround-clock-v1';
import { ingestCraneTelemetryV1 } from '@/lib/turnaround/crane-dwell-matrix';
import { buildTurnaroundLedgerReportV1 } from '@/lib/turnaround/turnaround-ledger-report';

describe('Turnaround clock rules, crane telemetry quarantine, and ledger report', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('handles leap-day recurring holidays and multi-year boundaries', () => {
    const leapRule = {
      ...DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL,
      fixedDates: ['--02-29', '--01-26'],
    };
    const feb29_2028 = Date.UTC(2028, 1, 29, 12, 0, 0);
    const feb29_2027 = Date.UTC(2027, 1, 29, 12, 0, 0);
    expect(isDateHolidayForRuleV1(feb29_2028, leapRule)).toBe(true);
    expect(isDateHolidayForRuleV1(feb29_2027, leapRule)).toBe(false);

    const acrossYear = calcTurnaroundDemurrageV1(
      Date.UTC(2026, 11, 20, 0, 0, 0),
      Date.UTC(2027, 1, 5, 0, 0, 0),
      DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL
    );
    expect(acrossYear.totalStayDays).toBe(47);
    expect(acrossYear.billableDays).toBeGreaterThan(0);
  });

  it('quarantines vessel on critical crane telemetry sample', () => {
    const store = getTerminalStoreV1();
    const res = ingestCraneTelemetryV1(store, [
      {
        smplId: 'SMP_CRN_01',
        vslId: 'VSL_KANDLA_01',
        brthCode: 'BTH_W1',
        crnId: 'CRN_01',
        tempCelsius: 96,
        maxSafeCelsius: 80,
        windKnots: 22,
        maxSafeWindKnots: 45,
        tsEpochMs: Date.UTC(2026, 0, 11, 14, 0, 0),
        sevCode: 'CRITICAL',
      },
    ]);
    expect(res.accepted).toBe(true);
    expect(res.quarantined).toBe(true);
    expect(store.vessels.VSL_KANDLA_01.phase).toBe('HELD');
  });

  it('aggregates vessel turnaround demurrage and critical excursions', () => {
    const store = getTerminalStoreV1();
    ingestCraneTelemetryV1(store, [
      {
        smplId: 'SMP_CRN_02',
        vslId: 'VSL_BUSAN_02',
        brthCode: 'BTH_E2',
        crnId: 'CRN_03',
        tempCelsius: 88,
        maxSafeCelsius: 80,
        windKnots: 18,
        maxSafeWindKnots: 40,
        tsEpochMs: Date.UTC(2026, 1, 4, 10, 0, 0),
        sevCode: 'CRITICAL',
      },
    ]);

    const report = buildTurnaroundLedgerReportV1(store, 'USD');
    expect(report.rows.length).toBe(5);
    expect(report.totalCriticalExcursions).toBe(1);
    expect(report.totalDemurrageInReportCcy).toBeGreaterThanOrEqual(0);
  });
});