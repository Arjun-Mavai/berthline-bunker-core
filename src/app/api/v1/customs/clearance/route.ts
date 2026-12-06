import { NextRequest, NextResponse } from 'next/server';
import { VslManifestLine, getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { evaluateBondedCargoLinesV1 } from '@/lib/customs/bonded-cargo-gate';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();
    const vslId = String(body.vslId || '');
    const lines = Array.isArray(body.lines) ? (body.lines as VslManifestLine[]) : [];
    const dutyRateBps = typeof body.dutyRateBps === 'number' ? body.dutyRateBps : 750;
    const nowEpochMs = Number(body.nowEpochMs || Date.now());

    const assessment = evaluateBondedCargoLinesV1(store, vslId, lines, dutyRateBps, nowEpochMs);
    if (assessment.clearanceStatus === 'REJECTED') {
      return NextResponse.json({ error: 'CARGO_REJECTED', assessment }, { status: 422 });
    }
    return NextResponse.json({ ok: true, assessment }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}