import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import {
  DEFAULT_BUNKER_BARGES_V1,
  computeMaxPumpableUnitsV1,
  dispatchBargeFuelTransferV1,
  getBargeTransfersV1,
} from '@/lib/bunker/barge-tank-gauging';
import { buildTerminalLedgerExportV1 } from '@/lib/settlement/terminal-ledger-exporter';
import { POST as postBargeDispatch } from '@/app/api/v1/bunkers/barge-dispatch/route';
import { GET as getLedgerSummary } from '@/app/api/v1/settlements/ledger-summary/route';

describe('Barge fuel transfer gauging and terminal ledger export', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('caps fuel delivery by pumping window and available barge inventory', () => {
    const store = getTerminalStoreV1();
    const max2h = computeMaxPumpableUnitsV1(DEFAULT_BUNKER_BARGES_V1.BRG_KDL_01, 2);
    expect(max2h).toBe(500);

    const res = dispatchBargeFuelTransferV1(store, {
      xferId: 'XFER_01',
      bargeId: 'BRG_KDL_01',
      vslId: 'VSL_KANDLA_01',
      targetUnits: 700,
      durationHours: 2,
      nowEpochMs: Date.UTC(2026, 0, 11, 10, 0, 0),
    });

    expect(res.ok).toBe(true);
    expect(res.deliveredUnits).toBe(500);
    expect(res.remainingBargeUnits).toBe(1300);
    expect(store.vessels.VSL_KANDLA_01.phase).toBe('BUNKERING');
    expect(getBargeTransfersV1(store).length).toBe(1);
  });

  it('rejects duplicate transfer IDs and terminal mismatches', () => {
    const store = getTerminalStoreV1();
    dispatchBargeFuelTransferV1(store, {
      xferId: 'XFER_DUP',
      bargeId: 'BRG_KDL_01',
      vslId: 'VSL_KANDLA_01',
      targetUnits: 100,
      durationHours: 1,
      nowEpochMs: Date.UTC(2026, 0, 11, 10, 0, 0),
    });

    const dup = dispatchBargeFuelTransferV1(store, {
      xferId: 'XFER_DUP',
      bargeId: 'BRG_KDL_01',
      vslId: 'VSL_KANDLA_01',
      targetUnits: 100,
      durationHours: 1,
      nowEpochMs: Date.UTC(2026, 0, 11, 11, 0, 0),
    });
    expect(dup.ok).toBe(false);
    expect(dup.code).toBe('DUPLICATE_TRANSFER_ID');

    const mismatch = dispatchBargeFuelTransferV1(store, {
      xferId: 'XFER_MM',
      bargeId: 'BRG_PUS_01',
      vslId: 'VSL_KANDLA_01',
      targetUnits: 100,
      durationHours: 1,
      nowEpochMs: Date.UTC(2026, 0, 11, 12, 0, 0),
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.code).toBe('BARGE_TERMINAL_MISMATCH');
  });

  it('builds ledger export summary and serves both barge and ledger routes', async () => {
    const store = getTerminalStoreV1();
    const summary = buildTerminalLedgerExportV1(store, 'USD', Date.UTC(2026, 0, 20, 0, 0, 0));
    expect(summary.lines.length).toBe(5);
    expect(summary.journalChainValid).toBe(true);

    const req = new NextRequest('http://localhost/api/v1/bunkers/barge-dispatch', {
      method: 'POST',
      body: JSON.stringify({
        xferId: 'API_XFER_1',
        bargeId: 'BRG_KDL_01',
        vslId: 'VSL_KANDLA_01',
        targetUnits: 200,
        durationHours: 1,
        nowEpochMs: Date.UTC(2026, 0, 11, 14, 0, 0),
      }),
    });
    const postRes = await postBargeDispatch(req);
    expect(postRes.status).toBe(201);

    const getRes = await getLedgerSummary(
      new NextRequest('http://localhost/api/v1/settlements/ledger-summary?reportCcy=USD')
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.ok).toBe(true);
    expect(getJson.summary.lines.length).toBe(5);
  });
});