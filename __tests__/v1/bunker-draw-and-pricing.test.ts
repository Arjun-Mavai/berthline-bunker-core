import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { executeBunkerDrawV1, runBatchBunkerDrawsV1 } from '@/lib/bunker/bunker-pool-ledger';
import { quoteBunkerBatchPriceV1, resolveTierDiscountBpsV1 } from '@/lib/bunker/bunker-price-curve';
import { buildBunkerAuditReportV1 } from '@/lib/bunker/bunker-allocation-audit';

describe('Bunker pool draws, tier pricing curve, and audit report', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('tracks cumulative prior draws and caps draw at remaining pool units', () => {
    const store = getTerminalStoreV1();
    const d1 = executeBunkerDrawV1(store, {
      drawId: 'DRAW_A1',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 400,
      nowEpochMs: Date.UTC(2026, 0, 11, 2, 0, 0),
    });
    expect(d1.ok).toBe(true);
    expect(d1.draw?.priorUnits).toBe(0);

    const d2 = executeBunkerDrawV1(store, {
      drawId: 'DRAW_A2',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 1200,
      nowEpochMs: Date.UTC(2026, 0, 11, 4, 0, 0),
    });
    expect(d2.ok).toBe(true);
    expect(d2.draw?.priorUnits).toBe(400);
    expect(d2.draw?.grantedUnits).toBe(600);
    // Initial reservedUnits (200) + d1 (400) + d2 (600) = 1200
    expect(store.pools.POOL_VLSFO_A.reservedUnits).toBe(1200);
  });

  it('rejects draws on settled vessels or invalid unit quantities', () => {
    const store = getTerminalStoreV1();
    const settledTry = executeBunkerDrawV1(store, {
      drawId: 'DRAW_SETTLED',
      vslId: 'VSL_YOKOH_05',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 50,
      nowEpochMs: Date.UTC(2026, 4, 5, 0, 0, 0),
    });
    expect(settledTry.ok).toBe(false);
    expect(settledTry.code).toBe('VESSEL_CLOSED');

    const zeroTry = executeBunkerDrawV1(store, {
      drawId: 'DRAW_ZERO',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 0,
      nowEpochMs: Date.UTC(2026, 0, 11, 5, 0, 0),
    });
    expect(zeroTry.ok).toBe(false);
    expect(zeroTry.code).toBe('INVALID_DRAW_UNITS');
  });

  it('computes volume discount tiers and currency-converted quotes', () => {
    expect(resolveTierDiscountBpsV1(50)).toBe(0);
    expect(resolveTierDiscountBpsV1(250)).toBe(150);
    expect(resolveTierDiscountBpsV1(750)).toBe(300);

    const quote = quoteBunkerBatchPriceV1('VLSFO_05', 200, 'EUR');
    expect(quote.appliedDiscountBps).toBe(150);
    expect(quote.netUsdMicros).toBe(122_140_000);
    expect(quote.quotedMicros).toBeGreaterThan(0);
  });

  it('builds bunker utilization and vessel fee audit report', () => {
    const store = getTerminalStoreV1();
    executeBunkerDrawV1(store, {
      drawId: 'DRAW_AUDIT_1',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 100,
      nowEpochMs: Date.UTC(2026, 0, 11, 6, 0, 0),
    });
    runBatchBunkerDrawsV1(store, [
      {
        drawId: 'BATCH_1',
        vslId: 'VSL_KANDLA_01',
        poolId: 'POOL_VLSFO_A',
        reqUnits: 50,
        nowEpochMs: Date.UTC(2026, 0, 11, 7, 0, 0),
      },
    ]);

    const report = buildBunkerAuditReportV1(store, 'USD');
    expect(report.pools.length).toBe(3);
    expect(report.vessels.length).toBe(5);
    // Seed vessels carry pre-existing bnkrFeeMicros against empty initial draws
    expect(report.driftDetectedCount).toBe(5);
  });
});