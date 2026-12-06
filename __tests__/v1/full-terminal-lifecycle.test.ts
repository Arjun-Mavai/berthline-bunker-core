import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { allocateVesselBerthV1 } from '@/lib/berth/berth-slot-engine';
import { scheduleTugAssistV1 } from '@/lib/pilotage/tug-pilot-scheduler';
import { executeBunkerDrawV1 } from '@/lib/bunker/bunker-pool-ledger';
import { allocateQuayCraneShiftV1 } from '@/lib/turnaround/crane-shift-scheduler';
import { runClearingWaterfallV1 } from '@/lib/settlement/clearing-waterfall-engine';
import { verifyTerminalJournalChainV1 } from '@/lib/audit/journal-chain-verifier';

describe('Full vessel turnaround lifecycle across berth, pilotage, bunker, crane, and clearing', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('runs a complete multi-stage workflow while preserving journal chain integrity', () => {
    const store = getTerminalStoreV1();
    const baseTs = Date.UTC(2026, 5, 10, 8, 0, 0);

    const alloc = allocateVesselBerthV1(store, {
      reqId: 'LC_BRTH_1',
      vslId: 'VSL_KANDLA_01',
      targetBrthCode: 'BTH_E2',
      arrEpochMs: Date.UTC(2026, 5, 12, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 5, 15, 0, 0, 0),
      loMeters: 245,
      draftMeters: 12.4,
      nowEpochMs: baseTs,
    });
    expect(alloc.ok).toBe(true);

    const draw = executeBunkerDrawV1(store, {
      drawId: 'LC_BNKR_1',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 120,
      nowEpochMs: baseTs + 3600_000,
    });
    expect(draw.ok).toBe(true);

    const crane = allocateQuayCraneShiftV1(store, {
      allocId: 'LC_CRN_1',
      vslId: 'VSL_KANDLA_01',
      crnId: 'CRN_E2_A',
      shiftCode: 'DAY_SHIFT',
      startEpochMs: Date.UTC(2026, 5, 12, 6, 0, 0),
      endEpochMs: Date.UTC(2026, 5, 12, 10, 0, 0),
      plannedMoves: 60,
      nowEpochMs: baseTs + 7200_000,
    });
    expect(crane.ok).toBe(false);
    expect(crane.code).toBe('CRANE_BERTH_MISMATCH');

    const tug = scheduleTugAssistV1(store, {
      assignId: 'LC_TUG_1',
      vslId: 'VSL_KANDLA_01',
      tugId: 'TUG_KDL_01',
      serviceKind: 'ARRIVAL_ASSIST',
      startEpochMs: Date.UTC(2026, 5, 11, 22, 0, 0),
      endEpochMs: Date.UTC(2026, 5, 12, 0, 0, 0),
      nowEpochMs: baseTs + 10800_000,
    });
    expect(tug.ok).toBe(true);

    const clear = runClearingWaterfallV1(
      store,
      'VSL_KANDLA_01',
      [
        {
          legId: 'LC_PAY_1',
          vslId: 'VSL_KANDLA_01',
          ccy: 'USD',
          amtMicros: 20_000_000,
          spreadBps: 75,
        },
      ],
      baseTs + 14400_000
    );
    expect(clear.creditedPayMicros).toBe(19_850_000);

    const chain = verifyTerminalJournalChainV1(store);
    expect(chain.valid).toBe(true);
    expect(chain.totalEntries).toBeGreaterThanOrEqual(4);
  });
});