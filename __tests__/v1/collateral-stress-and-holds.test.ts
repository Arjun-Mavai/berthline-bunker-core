import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { runCollateralStressTestV1 } from '@/lib/settlement/collateral-stress-matrix';
import {
  listHeldManifestVesselsV1,
  releaseManifestOrQuarantineHoldV1,
} from '@/lib/customs/manifest-hold-auditor';

describe('Collateral stress scenarios and quarantine release workflow', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('models FX shock and extra haircut stress on collateral coverage', () => {
    const store = getTerminalStoreV1();
    const stress = runCollateralStressTestV1(
      store,
      { VSL_KANDLA_01: 'OP_ALPHA' },
      [
        {
          instrId: 'G_STRESS_1',
          opId: 'OP_ALPHA',
          ccy: 'USD',
          faceMicros: 30_000_000,
          haircutBps: 500,
          active: true,
        },
      ],
      'USD',
      {
        scenarioCode: 'FX_DROP_25_HAIRCUT_1000',
        extraHaircutBps: 1000,
        fxShockBps: -2500,
      }
    );

    expect(stress.rows.length).toBeGreaterThan(0);
    const alphaRow = stress.rows.find((r) => r.opId === 'OP_ALPHA');
    expect(alphaRow).toBeDefined();
    expect(alphaRow?.stressedStatus).toBe('DEFICIT');
  });

  it('lists held vessels and releases hold once valid audit credentials are provided', () => {
    const store = getTerminalStoreV1();
    const heldList = listHeldManifestVesselsV1(store);
    expect(heldList.some((h) => h.vslId === 'VSL_ROTTER_04')).toBe(true);

    const rel = releaseManifestOrQuarantineHoldV1(store, {
      vslId: 'VSL_ROTTER_04',
      inspectorId: 'INSP_RTM_12',
      releaseNote: 'Thermal excursion verified safe after cooldown',
      nowEpochMs: Date.UTC(2026, 3, 8, 12, 0, 0),
    });

    expect(rel.ok).toBe(true);
    expect(rel.phaseAfter).toBe('BERTHED');
    expect(store.vessels.VSL_ROTTER_04.phase).toBe('BERTHED');
  });
});