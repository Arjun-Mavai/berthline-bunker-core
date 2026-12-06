import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { POST as postBunkerDraw } from '@/app/api/v1/bunkers/draw/route';
import { POST as postClaimSettle } from '@/app/api/v1/claims/settle/route';
import { GET as getHeldList, POST as postReleaseHold } from '@/app/api/v1/quarantine/release/route';

describe('Claims settlement and quarantine release API routes', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('settles an off-spec claim via POST /api/v1/claims/settle', async () => {
    await postBunkerDraw(
      new NextRequest('http://localhost/api/v1/bunkers/draw', {
        method: 'POST',
        body: JSON.stringify({
          drawId: 'DRW_API_CLM',
          vslId: 'VSL_KANDLA_01',
          poolId: 'POOL_VLSFO_A',
          reqUnits: 80,
          nowEpochMs: Date.UTC(2026, 0, 11, 3, 0, 0),
        }),
      })
    );

    const claimReq = new NextRequest('http://localhost/api/v1/claims/settle', {
      method: 'POST',
      body: JSON.stringify({
        claimId: 'CLM_API_1',
        vslId: 'VSL_KANDLA_01',
        drawId: 'DRW_API_CLM',
        grade: 'VLSFO_05',
        claimedUnits: 80,
        unitPriceMicros: 620_000,
        ccy: 'USD',
        measuredSulfurPct: 0.85,
        measuredFlashPointCelsius: 65,
        measuredViscosityCstAt50C: 200,
        measuredWaterPct: 0.2,
        nowEpochMs: Date.UTC(2026, 0, 11, 9, 0, 0),
      }),
    });

    const claimRes = await postClaimSettle(claimReq);
    expect(claimRes.status).toBe(201);
    const json = await claimRes.json();
    expect(json.outcome.approvedCreditMicros).toBe(1_984_000);
  });

  it('lists held vessels and releases hold via /api/v1/quarantine/release', async () => {
    const getRes = await getHeldList();
    expect(getRes.status).toBe(200);

    const postRes = await postReleaseHold(
      new NextRequest('http://localhost/api/v1/quarantine/release', {
        method: 'POST',
        body: JSON.stringify({
          vslId: 'VSL_ROTTER_04',
          inspectorId: 'SUP_01',
          releaseNote: 'Cleared by terminal safety desk',
          nowEpochMs: Date.UTC(2026, 3, 9, 10, 0, 0),
        }),
      })
    );
    expect(postRes.status).toBe(200);
    const data = await postRes.json();
    expect(data.outcome.phaseAfter).toBe('BERTHED');
  });
});