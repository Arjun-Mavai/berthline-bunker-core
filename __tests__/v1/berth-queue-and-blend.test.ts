import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { scoreBerthCandidatesForVesselV1 } from '@/lib/berth/berth-queue-optimizer';
import { computeBlendedBunkerQuoteV1 } from '@/lib/bunker/bunker-blend-calculator';

describe('Berth queue scoring and blended bunker pricing', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('ranks berths that fit dimensions without window clashes higher', () => {
    const store = getTerminalStoreV1();
    const ranked = scoreBerthCandidatesForVesselV1(
      store,
      'VSL_KANDLA_01',
      Date.UTC(2026, 6, 10, 0, 0, 0),
      Date.UTC(2026, 6, 12, 0, 0, 0)
    );
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].fitsDimensions).toBe(true);
    expect(ranked[0].hasWindowClash).toBe(false);
  });

  it('calculates blended bunker quote across fuel grades', () => {
    const blended = computeBlendedBunkerQuoteV1(
      200,
      [
        { grade: 'VLSFO_05', ratioPct: 60 },
        { grade: 'MGO_01', ratioPct: 40 },
      ],
      'USD'
    );
    expect(blended.validRatio).toBe(true);
    expect(blended.components.length).toBe(2);
    expect(blended.blendedQuotedMicros).toBeGreaterThan(0);
  });
});