import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { reconcileVesselTariffsV1 } from '@/lib/settlement/port-tariff-reconciler';
import { buildVesselAgingBucketsV1 } from '@/lib/settlement/vessel-aging-bucket';
import { runClearingWaterfallV1 } from '@/lib/settlement/clearing-waterfall-engine';
import { evalOperatorCollateralMatrixV1 } from '@/lib/settlement/collateral-cover-matrix';
import { buildPortGovernanceBoardV1 } from '@/lib/settlement/port-governance-board';
import { runSettlementBatchV1 } from '@/lib/settlement/settlement-batch-processor';

describe('Settlement reconciliation, aging, clearing waterfall, and governance board', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('excludes DRAFT and VOIDED notes and honors superseded notes when replacement is POSTED', () => {
    const store = getTerminalStoreV1();
    store.notes.push(
      {
        noteId: 'N_SUP_OLD',
        vslId: 'VSL_KANDLA_01',
        opId: 'OP_MARITIME_ALPHA',
        ccy: 'USD',
        amtMicros: 5_000_000,
        state: 'POSTED',
        issuedEpochMs: Date.UTC(2026, 0, 10, 9, 0, 0),
        replacedByNoteId: 'N_SUP_NEW',
      },
      {
        noteId: 'N_SUP_NEW',
        vslId: 'VSL_KANDLA_01',
        opId: 'OP_MARITIME_ALPHA',
        ccy: 'USD',
        amtMicros: 2_000_000,
        state: 'POSTED',
        issuedEpochMs: Date.UTC(2026, 0, 11, 9, 0, 0),
      }
    );

    const rows = reconcileVesselTariffsV1(store, ['VSL_KANDLA_01']);
    expect(rows[0].liveNoteCreditMicros).toBe(5_500_000);
    expect(rows[0].matched).toBe(true);
  });

  it('builds aging buckets and handles overpayment and spread in clearing waterfall', () => {
    const store = getTerminalStoreV1();
    const aging = buildVesselAgingBucketsV1(store, Date.UTC(2026, 0, 20, 0, 0, 0), 'USD');
    expect(aging.length).toBeGreaterThan(0);

    const clr = runClearingWaterfallV1(
      store,
      'VSL_KANDLA_01',
      [
        {
          legId: 'LEG_BIG',
          vslId: 'VSL_KANDLA_01',
          ccy: 'USD',
          amtMicros: 50_000_000,
          spreadBps: 50,
        },
      ],
      Date.UTC(2026, 0, 13, 0, 0, 0)
    );
    expect(clr.statusTag).toBe('OVERPAID');
    expect(clr.overpaidMicros).toBeGreaterThan(0);
    expect(clr.remainingBalanceMicros).toBe(0);
  });

  it('evaluates collateral matrix, governance board, and batch settlements', () => {
    const store = getTerminalStoreV1();
    const matrix = evalOperatorCollateralMatrixV1(
      store,
      {
        VSL_KANDLA_01: 'OP_MARITIME_ALPHA',
        VSL_BUSAN_02: 'OP_PACIFIC_BETA',
        VSL_JEBEL_03: 'OP_GULF_GAMMA',
        VSL_ROTTER_04: 'OP_NORTHSEA_DELTA',
      },
      [
        {
          instrId: 'INS_01',
          opId: 'OP_MARITIME_ALPHA',
          ccy: 'USD',
          faceMicros: 30_000_000,
          haircutBps: 1000,
          active: true,
        },
      ],
      'USD'
    );
    expect(matrix.length).toBeGreaterThan(0);

    const board = buildPortGovernanceBoardV1(
      store,
      { VSL_KANDLA_01: 'OP_MARITIME_ALPHA' },
      [],
      'USD'
    );
    expect(board.reconcileCount).toBe(5);

    const batch = runSettlementBatchV1(
      store,
      [
        { vslId: 'VSL_KANDLA_01', legs: [], settleIfCleared: false },
        { vslId: 'UNKNOWN_VSL', legs: [] },
      ],
      'USD',
      Date.UTC(2026, 0, 15, 0, 0, 0)
    );
    expect(batch.processedCount).toBe(1);
    expect(batch.failedCount).toBe(1);
  });
});