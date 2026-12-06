import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { allocateVesselBerthV1 } from '@/lib/berth/berth-slot-engine';
import {
  lockVesselQuarantineV1,
  releaseVesselQuarantineV1,
  scanBerthConflictsV1,
} from '@/lib/berth/berth-conflict-checker';
import { auditBerthScheduleV1 } from '@/lib/berth/berth-schedule-auditor';

describe('Berth slot allocation and quarantine lifecycle', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('rejects berthing on quarantined or settled vessels', () => {
    const store = getTerminalStoreV1();
    const heldRes = allocateVesselBerthV1(store, {
      reqId: 'REQ_HELD_1',
      vslId: 'VSL_ROTTER_04',
      targetBrthCode: 'BTH_E2',
      arrEpochMs: Date.UTC(2026, 5, 10, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 5, 12, 0, 0, 0),
      loMeters: 280,
      draftMeters: 13.2,
      nowEpochMs: Date.UTC(2026, 5, 1, 0, 0, 0),
    });
    expect(heldRes.ok).toBe(false);
    expect(heldRes.code).toBe('VESSEL_QUARANTINED');

    const settledRes = allocateVesselBerthV1(store, {
      reqId: 'REQ_SET_1',
      vslId: 'VSL_YOKOH_05',
      targetBrthCode: 'BTH_E2',
      arrEpochMs: Date.UTC(2026, 5, 10, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 5, 12, 0, 0, 0),
      loMeters: 220,
      draftMeters: 11.5,
      nowEpochMs: Date.UTC(2026, 5, 1, 0, 0, 0),
    });
    expect(settledRes.ok).toBe(false);
    expect(settledRes.code).toBe('VESSEL_CLOSED');
  });

  it('rejects oversized vessel dimensions and invalid stay windows', () => {
    const store = getTerminalStoreV1();
    const tooLong = allocateVesselBerthV1(store, {
      reqId: 'REQ_LO_MAX',
      vslId: 'VSL_KANDLA_01',
      targetBrthCode: 'BTH_N1',
      arrEpochMs: Date.UTC(2026, 6, 1, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 6, 3, 0, 0, 0),
      loMeters: 245,
      draftMeters: 11.0,
      nowEpochMs: Date.UTC(2026, 5, 15, 0, 0, 0),
    });
    expect(tooLong.ok).toBe(false);
    expect(tooLong.code).toBe('DIMENSION_EXCEEDS_BERTH');

    const badWindow = allocateVesselBerthV1(store, {
      reqId: 'REQ_WIN_BAD',
      vslId: 'VSL_KANDLA_01',
      targetBrthCode: 'BTH_N1',
      arrEpochMs: Date.UTC(2026, 6, 5, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 6, 4, 0, 0, 0),
      loMeters: 200,
      draftMeters: 10.5,
      nowEpochMs: Date.UTC(2026, 5, 15, 0, 0, 0),
    });
    expect(badWindow.ok).toBe(false);
    expect(badWindow.code).toBe('INVALID_STAY_WINDOW');
  });

  it('locks, blocks release without credentials, and releases with credentials', () => {
    const store = getTerminalStoreV1();
    const lockRes = lockVesselQuarantineV1(
      store,
      'VSL_KANDLA_01',
      'HULL_SEAL_CHECK',
      Date.UTC(2026, 0, 12, 6, 0, 0)
    );
    expect(lockRes.ok).toBe(true);
    expect(store.vessels.VSL_KANDLA_01.phase).toBe('HELD');

    const badRelease = releaseVesselQuarantineV1(
      store,
      'VSL_KANDLA_01',
      '   ',
      'QA_99',
      Date.UTC(2026, 0, 12, 8, 0, 0)
    );
    expect(badRelease.ok).toBe(false);
    expect(badRelease.code).toBe('MISSING_CLEARANCE_CREDS');

    const goodRelease = releaseVesselQuarantineV1(
      store,
      'VSL_KANDLA_01',
      'SUP_KDL_07',
      'QA_99',
      Date.UTC(2026, 0, 12, 9, 0, 0)
    );
    expect(goodRelease.ok).toBe(true);
    expect(store.vessels.VSL_KANDLA_01.phase).toBe('BERTHED');
  });

  it('audits schedule health and detects berth overlaps', () => {
    const store = getTerminalStoreV1();
    store.vessels.VSL_BUSAN_02.brthCode = 'BTH_W1';
    store.vessels.VSL_BUSAN_02.arrEpochMs = Date.UTC(2026, 0, 12, 0, 0, 0);
    store.vessels.VSL_BUSAN_02.etdEpochMs = Date.UTC(2026, 0, 16, 0, 0, 0);

    const conflicts = scanBerthConflictsV1(store);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].brthCode).toBe('BTH_W1');

    const audit = auditBerthScheduleV1(store);
    expect(audit.healthy).toBe(false);
    expect(audit.conflicts.length).toBe(1);
  });
});