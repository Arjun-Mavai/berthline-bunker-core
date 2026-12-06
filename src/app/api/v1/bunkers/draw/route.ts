import { NextRequest, NextResponse } from 'next/server';
import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { executeBunkerDrawV1 } from '@/lib/bunker/bunker-pool-ledger';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();
    const res = executeBunkerDrawV1(store, {
      drawId: String(body.drawId || ''),
      vslId: String(body.vslId || ''),
      poolId: String(body.poolId || ''),
      reqUnits: Number(body.reqUnits),
      nowEpochMs: Number(body.nowEpochMs || Date.now()),
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.code, result: res }, { status: 422 });
    }
    return NextResponse.json({ ok: true, result: res }, { status: res.replayed ? 200 : 201 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}