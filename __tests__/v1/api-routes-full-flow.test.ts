
import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { POST as postBerthAllocate } from '@/app/api/v1/berths/allocate/route';
import { POST as postBunkerDraw } from '@/app/api/v1/bunkers/draw/route';
import { POST as postPilotageDispatch } from '@/app/api/v1/pilotage/dispatch/route';
import { POST as postCustomsClearance } from '@/app/api/v1/customs/clearance/route';

describe('End-to-end API route smoke and error contracts', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('allocates berth and schedules pilotage tug via HTTP route handlers', async () => {
    const berthReq = new NextRequest('http://localhost/api/v1/berths/allocate', {
      method: 'POST',
      body: JSON.stringify({
        reqId: 'API_BRTH_1',
        vslId: 'VSL_KANDLA_01',
        targetBrthCode: 'BTH_E2',
        arrEpochMs: Date.UTC(2026, 7, 1, 0, 0, 0),
        etdEpochMs: Date.UTC(2026, 7, 3, 0, 0, 0),
        loMeters: 245,
        draftMeters: 12.4,
        nowEpochMs: Date.UTC(2026, 6, 20, 0, 0, 0),
      }),
    });
    const berthRes = await postBerthAllocate(berthReq);
    expect(berthRes.status).toBe(201);

    const tugReq = new NextRequest('http://localhost/api/v1/pilotage/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        assignId: 'API_TUG_1',
        vslId: 'VSL_KANDLA_01',
        tugId: 'TUG_KDL_01',
        serviceKind: 'ARRIVAL_ASSIST',
        startEpochMs: Date.UTC(2026, 7, 1, 0, 0, 0),
        endEpochMs: Date.UTC(2026, 7, 1, 2, 0, 0),
        nowEpochMs: Date.UTC(2026, 7, 1, 0, 0, 0),
      }),
    });
    const tugRes = await postPilotageDispatch(tugReq);
    expect(tugRes.status).toBe(201);
  });

  it('processes bunker draw and bonded customs clearance routes', async () => {
    const drawReq = new NextRequest('http://localhost/api/v1/bunkers/draw', {
      method: 'POST',
      body: JSON.stringify({
        drawId: 'API_DRW_1',
        vslId: 'VSL_KANDLA_01',
        poolId: 'POOL_VLSFO_A',
        reqUnits: 75,
        nowEpochMs: Date.UTC(2026, 0, 11, 15, 0, 0),
      }),
    });
    const drawRes = await postBunkerDraw(drawReq);
    expect(drawRes.status).toBe(201);

    const custReq = new NextRequest('http://localhost/api/v1/customs/clearance', {
      method: 'POST',
      body: JSON.stringify({
        vslId: 'VSL_BUSAN_02',
        dutyRateBps: 500,
        lines: [
          {
            lineNo: 'API_LN_1',
            hsCode: '2710.19',
            cargoSku: 'SKU_BKR_01',
            qtyUnits: 20,
            unitValMicros: 500_000,
            ccy: 'EUR',
          },
        ],
      }),
    });
    const custRes = await postCustomsClearance(custReq);
    expect(custRes.status).toBe(200);
    const custJson = await custRes.json();
    expect(custJson.assessment.clearanceStatus).toBe('APPROVED');
  });
});