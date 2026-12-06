import { NextRequest, NextResponse } from 'next/server';
import { PortCcyCode, getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { reconcileVesselTariffsV1 } from '@/lib/settlement/port-tariff-reconciler';
import { buildVesselAgingBucketsV1 } from '@/lib/settlement/vessel-aging-bucket';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      reportCcy?: PortCcyCode;
      asOfEpochMs?: number;
      vslIds?: string[];
    };
    const store = getTerminalStoreV1();
    const reportCcy: PortCcyCode = body.reportCcy || 'USD';
    const asOfEpochMs =
      typeof body.asOfEpochMs === 'number' && Number.isFinite(body.asOfEpochMs)
        ? body.asOfEpochMs
        : Date.now();
    const vslIds = Array.isArray(body.vslIds) ? body.vslIds : undefined;

    const reconcile = reconcileVesselTariffsV1(store, vslIds, asOfEpochMs);
    const aging = buildVesselAgingBucketsV1(store, asOfEpochMs, reportCcy);
    return NextResponse.json({ ok: true, reconcile, aging }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}