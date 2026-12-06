import { NextRequest, NextResponse } from 'next/server';
import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { allocateVesselBerthV1 } from '@/lib/berth/berth-slot-engine';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();
    const out = allocateVesselBerthV1(store, {
      reqId: String(body.reqId || ''),
      vslId: String(body.vslId || ''),
      targetBrthCode: String(body.targetBrthCode || ''),
      arrEpochMs: Number(body.arrEpochMs),
      etdEpochMs: Number(body.etdEpochMs),
      loMeters: Number(body.loMeters),
      draftMeters: Number(body.draftMeters),
      nowEpochMs: Number(body.nowEpochMs || Date.now()),
    });
    if (!out.ok) {
      return NextResponse.json({ error: out.code, result: out }, { status: 409 });
    }
    return NextResponse.json({ ok: true, result: out }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}