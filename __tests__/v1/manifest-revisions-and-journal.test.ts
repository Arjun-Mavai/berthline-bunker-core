import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { GET as getManifest, POST as postManifest } from '@/app/api/v1/vessels/manifest/route';
import { GET as getManifestHistory } from '@/app/api/v1/vessels/manifest/history/route';

describe('Vessel manifest amendments, re-inspection gate, and history endpoint', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('triggers HELD state on HS code change or large unit delta and records journal entries', async () => {
    const req = new NextRequest('http://localhost/api/v1/vessels/manifest', {
      method: 'POST',
      body: JSON.stringify({
        vslId: 'VSL_KANDLA_01',
        revTag: 'REV_2',
        nowEpochMs: Date.UTC(2026, 0, 11, 10, 0, 0),
        lines: [
          {
            lineNo: 'LN_01',
            hsCode: '2710.20',
            cargoSku: 'SKU_FUEL_90',
            qtyUnits: 120,
            unitValMicros: 600_000,
            ccy: 'USD',
          },
          {
            lineNo: 'LN_02',
            hsCode: '8479.89',
            cargoSku: 'SKU_PUMP_12',
            qtyUnits: 45,
            unitValMicros: 400_000,
            ccy: 'USD',
          },
        ],
      }),
    });

    const res = await postManifest(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.requiresReinspection).toBe(true);
    expect(json.phaseAfter).toBe('HELD');

    const store = getTerminalStoreV1();
    const kinds = store.journal.map((j) => j.kindTag);
    expect(kinds).toContain('MNF_REV_V1');
    expect(kinds).toContain('MNF_HOLD_V1');
  });

  it('returns 404 for unknown vessel and lists history after amendments', async () => {
    const missingReq = new NextRequest('http://localhost/api/v1/vessels/manifest?vslId=NO_SUCH');
    const missingRes = await getManifest(missingReq);
    expect(missingRes.status).toBe(404);

    const histReq = new NextRequest(
      'http://localhost/api/v1/vessels/manifest/history?vslId=VSL_KANDLA_01'
    );
    const histRes = await getManifestHistory(histReq);
    expect(histRes.status).toBe(200);
    const histJson = await histRes.json();
    expect(histJson.vslId).toBe('VSL_KANDLA_01');
    expect(histJson.latestSeq).toBe(1);
  });
});