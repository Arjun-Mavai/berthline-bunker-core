import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { executeBunkerDrawV1 } from '@/lib/bunker/bunker-pool-ledger';
import { settleBunkerOffSpecClaimV1 } from '@/lib/claims/bunker-claim-adjuster';
import {
  allocateQuayCraneShiftV1,
  computeCraneShiftHoursV1,
  getCraneAllocationsV1,
} from '@/lib/turnaround/crane-shift-scheduler';

describe('Off-spec bunker claims and quay crane shift allocation', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('issues posted credit note on off-spec bunker breach', () => {
    const store = getTerminalStoreV1();
    executeBunkerDrawV1(store, {
      drawId: 'DRW_CLM_1',
      vslId: 'VSL_KANDLA_01',
      poolId: 'POOL_VLSFO_A',
      reqUnits: 100,
      nowEpochMs: Date.UTC(2026, 0, 11, 4, 0, 0),
    });

    const outcome = settleBunkerOffSpecClaimV1(store, {
      claimId: 'CLM_01',
      vslId: 'VSL_KANDLA_01',
      drawId: 'DRW_CLM_1',
      grade: 'VLSFO_05',
      claimedUnits: 100,
      unitPriceMicros: 620_000,
      ccy: 'USD',
      reading: {
        sampleId: 'SMP_OFF_1',
        grade: 'VLSFO_05',
        measuredSulfurPct: 0.9,
        measuredFlashPointCelsius: 50,
        measuredViscosityCstAt50C: 250,
        measuredWaterPct: 0.2,
      },
      nowEpochMs: Date.UTC(2026, 0, 11, 8, 0, 0),
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.code).toBe('CLAIM_CREDITED');
    expect(outcome.appliedBps).toBe(800);
    expect(outcome.approvedCreditMicros).toBe(4_960_000);
    expect(store.notes.some((n) => n.noteId === 'NOTE_CLM_CLM_01' && n.state === 'POSTED')).toBe(true);
  });

  it('allocates quay crane shifts with night surcharge and blocks overlaps', () => {
    const store = getTerminalStoreV1();
    expect(computeCraneShiftHoursV1(1000, 1000 + 5 * 3600 * 1000)).toBe(5);

    const first = allocateQuayCraneShiftV1(store, {
      allocId: 'SHF_01',
      vslId: 'VSL_KANDLA_01',
      crnId: 'CRN_W1_A',
      shiftCode: 'NIGHT_SHIFT',
      startEpochMs: Date.UTC(2026, 0, 11, 20, 0, 0),
      endEpochMs: Date.UTC(2026, 0, 12, 2, 0, 0),
      plannedMoves: 45,
      nowEpochMs: Date.UTC(2026, 0, 11, 18, 0, 0),
    });

    expect(first.ok).toBe(true);
    expect(first.allocation?.chargeInAccCcy).toBe(7_125_000);
    expect(getCraneAllocationsV1(store).length).toBe(1);

    const conflict = allocateQuayCraneShiftV1(store, {
      allocId: 'SHF_02',
      vslId: 'VSL_KANDLA_01',
      crnId: 'CRN_W1_A',
      shiftCode: 'DAY_SHIFT',
      startEpochMs: Date.UTC(2026, 0, 12, 0, 0, 0),
      endEpochMs: Date.UTC(2026, 0, 12, 4, 0, 0),
      plannedMoves: 20,
      nowEpochMs: Date.UTC(2026, 0, 11, 19, 0, 0),
    });

    expect(conflict.ok).toBe(false);
    expect(conflict.code).toBe('CRANE_WINDOW_CONFLICT');
  });
});