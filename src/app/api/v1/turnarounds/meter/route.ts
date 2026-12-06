import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_TERMINAL_HOLIDAYS_V1,
  calcTurnaroundDemurrageV1,
} from '@/lib/turnaround/turnaround-clock-v1';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const trmlCode = String(body.trmlCode || 'INKDL');
    const rule = DEFAULT_TERMINAL_HOLIDAYS_V1[trmlCode] || DEFAULT_TERMINAL_HOLIDAYS_V1.INKDL;
    const calc = calcTurnaroundDemurrageV1(
      Number(body.arrEpochMs),
      Number(body.etdEpochMs),
      rule
    );
    return NextResponse.json({ ok: true, trmlCode, calc }, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'METER_ERROR';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}