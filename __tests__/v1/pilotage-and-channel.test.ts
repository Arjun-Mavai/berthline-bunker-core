import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import {
  computeBillableTugHoursV1,
  getTugAssignmentsV1,
  requiredBollardPullForVesselV1,
  scheduleTugAssistV1,
} from '@/lib/pilotage/tug-pilot-scheduler';
import { evaluateVesselChannelClearanceV1 } from '@/lib/pilotage/channel-draft-matrix';

describe('Tug pilotage scheduling and approach channel clearance', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('computes bollard pull and billable hours accurately', () => {
    expect(requiredBollardPullForVesselV1(200, 10)).toBeLessThanOrEqual(80);
    expect(computeBillableTugHoursV1(1000, 1000 + 90 * 60 * 1000)).toBe(2);
    expect(computeBillableTugHoursV1(2000, 1000)).toBe(0);
  });

  it('schedules tug assist and blocks overlapping windows or duplicate IDs', () => {
    const store = getTerminalStoreV1();
    const start = Date.UTC(2026, 0, 10, 7, 0, 0);
    const end = Date.UTC(2026, 0, 10, 9, 30, 0);

    const first = scheduleTugAssistV1(store, {
      assignId: 'ASG_01',
      vslId: 'VSL_KANDLA_01',
      tugId: 'TUG_KDL_02',
      serviceKind: 'ARRIVAL_ASSIST',
      startEpochMs: start,
      endEpochMs: end,
      nowEpochMs: start,
    });
    expect(first.ok).toBe(true);
    expect(first.assignment?.billableHours).toBe(3);
    expect(getTugAssignmentsV1(store).length).toBe(1);

    const overlap = scheduleTugAssistV1(store, {
      assignId: 'ASG_02',
      vslId: 'VSL_KANDLA_01',
      tugId: 'TUG_KDL_02',
      serviceKind: 'SHIFTING_ASSIST',
      startEpochMs: Date.UTC(2026, 0, 10, 8, 0, 0),
      endEpochMs: Date.UTC(2026, 0, 10, 10, 0, 0),
      nowEpochMs: start,
    });
    expect(overlap.ok).toBe(false);
    expect(overlap.code).toBe('TUG_WINDOW_CONFLICT');
  });

  it('evaluates channel draft and beam margins', () => {
    const store = getTerminalStoreV1();
    const clear = evaluateVesselChannelClearanceV1(store, 'VSL_KANDLA_01', 'CHN_KDL_MAIN', 36, 0.4);
    expect(clear.allowed).toBe(true);
    expect(clear.marginMeters).toBeGreaterThan(0);

    const beamFail = evaluateVesselChannelClearanceV1(store, 'VSL_KANDLA_01', 'CHN_KDL_MAIN', 50, 0.4);
    expect(beamFail.allowed).toBe(false);
    expect(beamFail.reasonCode).toBe('BEAM_EXCEEDS_CHANNEL');
  });
});