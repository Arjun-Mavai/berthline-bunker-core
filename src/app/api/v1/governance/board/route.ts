import { NextRequest, NextResponse } from 'next/server';
import { PortCcyCode, getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { buildPortGovernanceBoardV1 } from '@/lib/settlement/port-governance-board';
import { OperatorGuaranteeRecV1 } from '@/lib/settlement/collateral-cover-matrix';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getTerminalStoreV1();
    const reportCcy = (body.reportCcy || 'USD') as PortCcyCode;
    const opByVessel =
      body.opByVessel && typeof body.opByVessel === 'object'
        ? (body.opByVessel as Record<string, string>)
        : {};
    const instruments = Array.isArray(body.instruments)
      ? (body.instruments as OperatorGuaranteeRecV1[])
      : [];

    const board = buildPortGovernanceBoardV1(store, opByVessel, instruments, reportCcy);
    return NextResponse.json({ ok: true, board }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}