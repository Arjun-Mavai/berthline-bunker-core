import { NextRequest, NextResponse } from 'next/server';
import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { dispatchBargeFuelTransferV1 } from '@/lib/bunker/barge-tank-gauging';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();

    const result = dispatchBargeFuelTransferV1(store, {
      xferId: String(body.xferId || ''),
      bargeId: String(body.bargeId || ''),
      vslId: String(body.vslId || ''),
      targetUnits: Number(body.targetUnits),
      durationHours: Number(body.durationHours),
      nowEpochMs: Number(body.nowEpochMs || Date.now()),
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.code, result }, { status: 409 });
    }

    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}