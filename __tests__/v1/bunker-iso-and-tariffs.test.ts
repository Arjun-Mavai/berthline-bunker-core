import { describe, it, expect } from 'vitest';
import { evaluateBunkerQualitySampleV1 } from '@/lib/bunker/bunker-iso-quality';
import { calcPortTariffFeeMicrosV1, selectTariffBracketV1 } from '@/lib/settlement/tariff-tier-engine';

describe('Bunker ISO quality checks and port tariff tier brackets', () => {
  it('detects sulfur and water breaches on bunker samples', () => {
    const clean = evaluateBunkerQualitySampleV1({
      sampleId: 'SMP_ISO_1',
      grade: 'VLSFO_05',
      measuredSulfurPct: 0.42,
      measuredFlashPointCelsius: 68,
      measuredViscosityCstAt50C: 210,
      measuredWaterPct: 0.2,
    });
    expect(clean.compliant).toBe(true);
    expect(clean.recommendedDiscountBps).toBe(0);

    const dirty = evaluateBunkerQualitySampleV1({
      sampleId: 'SMP_ISO_2',
      grade: 'MGO_01',
      measuredSulfurPct: 0.35,
      measuredFlashPointCelsius: 55,
      measuredViscosityCstAt50C: 14,
      measuredWaterPct: 0.6,
    });
    expect(dirty.compliant).toBe(false);
    expect(dirty.breachCodes.length).toBe(4);
    expect(dirty.recommendedDiscountBps).toBe(1600);
  });

  it('selects tariff bracket and computes port tariff fees', () => {
    expect(selectTariffBracketV1(5_000_000).bracketCode).toBe('TIER_SMALL');
    expect(selectTariffBracketV1(25_000_000).bracketCode).toBe('TIER_MEDIUM');
    expect(selectTariffBracketV1(80_000_000).bracketCode).toBe('TIER_LARGE');

    const feeCalc = calcPortTariffFeeMicrosV1(20_000_000);
    expect(feeCalc.feeMicros).toBe(180_000);
    expect(feeCalc.totalWithFeeMicros).toBe(20_180_000);
  });
});