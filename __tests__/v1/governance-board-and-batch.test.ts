import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { POST as postGovernanceBoard } from '@/app/api/v1/governance/board/route';
import { POST as postMeter } from '@/app/api/v1/turnarounds/meter/route';
import { POST as postReconcile } from '@/app/api/v1/settlements/reconcile/route';

describe('Governance board, turnaround meter, and settlement reconcile API routes', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('serves governance board snapshot and rejects invalid JSON payloads', async () => {
    const req = new NextRequest('http://localhost/api/v1/governance/board', {
      method: 'POST',
      body: JSON.stringify({
        reportCcy: 'USD',
        opByVessel: { VSL_KANDLA_01: 'OP_MARITIME_ALPHA' },
        instruments: [],
      }),
    });
    const res = await postGovernanceBoard(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.board.reconcileCount).toBe(5);

    const badReq = new NextRequest('http://localhost/api/v1/governance/board', {
      method: 'POST',
      body: '{bad-json',
    });
    const badRes = await postGovernanceBoard(badReq);
    expect(badRes.status).toBe(400);
  });

  it('computes demurrage via meter route and runs settlement reconcile route', async () => {
    const meterReq = new NextRequest('http://localhost/api/v1/turnarounds/meter', {
      method: 'POST',
      body: JSON.stringify({
        trmlCode: 'INKDL',
        arrEpochMs: Date.UTC(2026, 0, 1, 0, 0, 0),
        etdEpochMs: Date.UTC(2026, 0, 10, 0, 0, 0),
      }),
    });
    const meterRes = await postMeter(meterReq);
    expect(meterRes.status).toBe(200);

    const recReq = new NextRequest('http://localhost/api/v1/settlements/reconcile', {
      method: 'POST',
      body: JSON.stringify({ reportCcy: 'USD' }),
    });
    const recRes = await postReconcile(recReq);
    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();
    expect(recJson.reconcile.length).toBe(5);
  });
});