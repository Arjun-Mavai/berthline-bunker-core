import { NextRequest, NextResponse } from 'next/server';
import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { TugServiceKindV1, scheduleTugAssistV1 } from '@/lib/pilotage/tug-pilot-scheduler';
import { evaluateVesselChannelClearanceV1 } from '@/lib/pilotage/channel-draft-matrix';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();
    const vslId = String(body.vslId || '');

    if (body.channelCode) {
      const channelCheck = evaluateVesselChannelClearanceV1(
        store,
        vslId,
        String(body.channelCode),
        Number(body.beamMeters || 32),
        Number(body.squatAllowanceMeters || 0.4)
      );
      if (!channelCheck.allowed) {
        return NextResponse.json(
          { error: channelCheck.reasonCode, channelCheck },
          { status: 422 }
        );
      }
    }

    const res = scheduleTugAssistV1(store, {
      assignId: String(body.assignId || ''),
      vslId,
      tugId: String(body.tugId || ''),
      serviceKind: (body.serviceKind || 'ARRIVAL_ASSIST') as TugServiceKindV1,
      startEpochMs: Number(body.startEpochMs),
      endEpochMs: Number(body.endEpochMs),
      nowEpochMs: Number(body.nowEpochMs || Date.now()),
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.code, result: res }, { status: 409 });
    }
    return NextResponse.json({ ok: true, result: res }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}