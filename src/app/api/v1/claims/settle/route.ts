import { NextRequest, NextResponse } from 'next/server';
import { FuelGradeCode, PortCcyCode, getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { settleBunkerOffSpecClaimV1 } from '@/lib/claims/bunker-claim-adjuster';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();

    const reading = body.reading || {
      sampleId: String(body.sampleId || 'SMP_DEFAULT'),
      grade: (body.grade || 'VLSFO_05') as FuelGradeCode,
      measuredSulfurPct: Number(body.measuredSulfurPct ?? 0.5),
      measuredFlashPointCelsius: Number(body.measuredFlashPointCelsius ?? 65),
      measuredViscosityCstAt50C: Number(body.measuredViscosityCstAt50C ?? 200),
      measuredWaterPct: Number(body.measuredWaterPct ?? 0.2),
    };

    const outcome = settleBunkerOffSpecClaimV1(store, {
      claimId: String(body.claimId || ''),
      vslId: String(body.vslId || ''),
      drawId: String(body.drawId || ''),
      grade: (body.grade || reading.grade || 'VLSFO_05') as FuelGradeCode,
      claimedUnits: Number(body.claimedUnits),
      unitPriceMicros: Number(body.unitPriceMicros),
      ccy: (body.ccy || 'USD') as PortCcyCode,
      reading,
      nowEpochMs: Number(body.nowEpochMs || Date.now()),
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.code, outcome }, { status: 422 });
    }

    return NextResponse.json({ ok: true, outcome }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}