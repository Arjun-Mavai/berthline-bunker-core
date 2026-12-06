import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { allocateVesselBerthV1 } from '@/lib/berth/berth-slot-engine';
import { executeBunkerDrawV1, runBatchBunkerDrawsV1 } from '@/lib/bunker/bunker-pool-ledger';
import {
  DEFAULT_TERMINAL_HOLIDAYS_V1,
  calcTurnaroundDemurrageV1,
} from '@/lib/turnaround/turnaround-clock-v1';
import { reconcileVesselTariffsV1 } from '@/lib/settlement/port-tariff-reconciler';
import { runClearingWaterfallV1 } from '@/lib/settlement/clearing-waterfall-engine';
import { evalOperatorCollateralMatrixV1 } from '@/lib/settlement/collateral-cover-matrix';

describe('Berthline Bunker Core v1 suite', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('allocates berth without collision and blocks conflicting window', () => {
    const store = getTerminalStoreV1();
    const okRes = allocateVesselBerthV1(store, {
      reqId: 'REQ_B1',
      vslId: 'VSL_KANDLA_01',
      targetBrthCode: 'BTH_E2',
      arrEpochMs: Date.UTC(2026, 5, 1, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 5, 4, 0, 0, 0),
      loMeters: 245,
      draftMeters: 12.4,
      nowEpochMs: Date.UTC(2026, 4, 20, 0, 0, 0),
    });
    expect(okRes.ok).toBe(true);

    const clashRes = allocateVesselBerthV1(store, {
      reqId: 'REQ_B2',
      vslId: 'VSL_JEBEL_03',
      targetBrthCode: 'BTH_E2',
      arrEpochMs: Date.UTC(2026, 5, 2, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 5, 5, 0, 0, 0),
      loMeters: 198,
      draftMeters: 10.8,
      nowEpochMs: Date.UTC(2026, 4, 20, 0, 0, 0),
    });
    expect(clashRes.ok).toBe(false);
    expect(clashRes.code).toBe('BERTH_SLOT_COLLISION');
  });

  it('executes bunker draw, replay, conflict, and batch draw', () => {
    const store = getTerminalStoreV1();
    const first = executeBunkerDrawV1(store, {
      drawId: 'DRW_01',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 150,
      nowEpochMs: Date.UTC(2026, 0, 11, 6, 0, 0),
    });
    expect(first.ok).toBe(true);
    expect(first.draw?.grantedUnits).toBe(150);

    const replay = executeBunkerDrawV1(store, {
      drawId: 'DRW_01',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 150,
      nowEpochMs: Date.UTC(2026, 0, 11, 6, 5, 0),
    });
    expect(replay.replayed).toBe(true);

    const conflict = executeBunkerDrawV1(store, {
      drawId: 'DRW_01',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 200,
      nowEpochMs: Date.UTC(2026, 0, 11, 6, 10, 0),
    });
    expect(conflict.ok).toBe(false);
    expect(conflict.code).toBe('DRAW_ID_CONFLICT');

    const batch = runBatchBunkerDrawsV1(store, [
      {
        drawId: 'B_DRW_1',
        vslId: 'VSL_KANDLA_01',
        poolId: 'POOL_VLSFO_A',
        reqUnits: 300,
        nowEpochMs: Date.UTC(2026, 0, 11, 7, 0, 0),
      },
      {
        drawId: 'B_DRW_1',
        vslId: 'VSL_KANDLA_01',
        poolId: 'POOL_VLSFO_A',
        reqUnits: 100,
        nowEpochMs: Date.UTC(2026, 0, 11, 7, 1, 0),
      },
    ]);
    expect(batch[0].ok).toBe(true);
    expect(batch[1].code).toBe('DUPLICATE_DRAW_ID');
  });

  it('calculates turnaround demurrage with recurring holidays and max span cap', () => {
    const rule = DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL;
    const res = calcTurnaroundDemurrageV1(
      Date.UTC(2026, 0, 20, 0, 0, 0),
      Date.UTC(2026, 0, 30, 0, 0, 0),
      rule
    );
    expect(res.totalStayDays).toBe(10);
    expect(res.demurrageMicros).toBeGreaterThanOrEqual(0);

    expect(() =>
      calcTurnaroundDemurrageV1(
        Date.UTC(2026, 0, 1, 0, 0, 0),
        Date.UTC(2037, 0, 10, 0, 0, 0),
        rule
      )
    ).toThrow('SPAN_EXCEEDS_3660_DAYS');
  });

  it('reconciles notes, runs clearing waterfall, and evaluates collateral matrix', () => {
    const store = getTerminalStoreV1();
    const recRows = reconcileVesselTariffsV1(store, ['VSL_KANDLA_01']);
    expect(recRows[0].liveNoteCreditMicros).toBe(3_500_000);

    const clr = runClearingWaterfallV1(
      store,
      'VSL_KANDLA_01',
      [
        {
          legId: 'LEG_01',
          vslId: 'VSL_KANDLA_01',
          ccy: 'USD',
          amtMicros: 10_000_000,
          spreadBps: 100,
        },
      ],
      Date.UTC(2026, 0, 12, 12, 0, 0)
    );
    expect(clr.fxSpreadMarginMicros).toBe(100_000);
    expect(clr.creditedPayMicros).toBe(9_900_000);

    const matrix = evalOperatorCollateralMatrixV1(
      store,
      { VSL_KANDLA_01: 'OP_MARITIME_ALPHA' },
      [
        {
          instrId: 'G1',
          opId: 'OP_MARITIME_ALPHA',
          ccy: 'USD',
          faceMicros: 50_000_000,
          haircutBps: 500,
          active: true,
        },
      ],
      'USD'
    );
    expect(matrix[0].statusTag).toBe('COVERED');
  });
});