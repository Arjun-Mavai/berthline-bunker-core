import { NextRequest, NextResponse } from 'next/server';
import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import {
  listHeldManifestVesselsV1,
  releaseManifestOrQuarantineHoldV1,
} from '@/lib/customs/manifest-hold-auditor';

export async function GET() {
  const store = getTerminalStoreV1();
  const heldVessels = listHeldManifestVesselsV1(store);
  return NextResponse.json({ ok: true, heldVessels }, { status: 200 });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();
    const outcome = releaseManifestOrQuarantineHoldV1(store, {
      vslId: String(body.vslId || ''),
      inspectorId: String(body.inspectorId || ''),
      releaseNote: String(body.releaseNote || ''),
      nowEpochMs: Number(body.nowEpochMs || Date.now()),
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.code, outcome }, { status: 409 });
    }

    return NextResponse.json({ ok: true, outcome }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}