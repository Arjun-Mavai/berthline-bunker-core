import { describe, it, expect } from 'vitest';
import { DEFAULT_TERMINAL_HOLIDAYS_V1 } from '@/lib/turnaround/turnaround-clock-v1';
import { validateTurnaroundRuleV1 } from '@/lib/turnaround/turnaround-schedule-validator';
import { diffManifestLinesV1 } from '@/lib/settlement/manifest-diff-calculator';

describe('Turnaround holiday rule validator and manifest line diffing', () => {
  it('validates default terminal holiday rules and catches bad entries', () => {
    const okReport = validateTurnaroundRuleV1(DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL);
    expect(okReport.valid).toBe(true);

    const badReport = validateTurnaroundRuleV1({
      ...DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL,
      fixedDates: ['12-25', '--13-45'],
      graceDays: -1,
    });
    expect(badReport.valid).toBe(false);
    expect(badReport.invalidEntries.length).toBe(2);
    expect(badReport.rateIssues.length).toBe(1);
  });

  it('flags reinspection when two lines are removed or net quantity delta is large', () => {
    const diff = diffManifestLinesV1(
      [
        { lineNo: 'L1', hsCode: '2710.19', cargoSku: 'S1', qtyUnits: 10, unitValMicros: 100_000, ccy: 'USD' },
        { lineNo: 'L2', hsCode: '2710.19', cargoSku: 'S2', qtyUnits: 15, unitValMicros: 100_000, ccy: 'USD' },
        { lineNo: 'L3', hsCode: '2710.19', cargoSku: 'S3', qtyUnits: 50, unitValMicros: 100_000, ccy: 'USD' },
      ],
      [
        { lineNo: 'L3', hsCode: '2710.19', cargoSku: 'S3', qtyUnits: 50, unitValMicros: 100_000, ccy: 'USD' },
      ]
    );
    expect(diff.removedLineCount).toBe(2);
    expect(diff.requiresReinspection).toBe(true);
  });
});