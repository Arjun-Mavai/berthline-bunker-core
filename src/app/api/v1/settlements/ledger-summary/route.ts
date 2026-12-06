import { NextRequest, NextResponse } from 'next/server';
import { PortCcyCode, getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { buildTerminalLedgerExportV1 } from '@/lib/settlement/terminal-ledger-exporter';

const VALID_CCYS: PortCcyCode[] = ['USD', 'EUR', 'SGD', 'JPY', 'INR'];

export async function GET(req: NextRequest) {
  const ccyParam = (req.nextUrl.searchParams.get('reportCcy') || 'USD').toUpperCase();
  const reportCcy: PortCcyCode = VALID_CCYS.includes(ccyParam as PortCcyCode)
    ? (ccyParam as PortCcyCode)
    : 'USD';

  const rawAsOf = req.nextUrl.searchParams.get('asOfEpochMs');
  const parsedAsOf = rawAsOf ? Number(rawAsOf) : Date.now();
  const asOfEpochMs = Number.isFinite(parsedAsOf) && parsedAsOf > 0 ? parsedAsOf : Date.now();

  const store = getTerminalStoreV1();
  const summary = buildTerminalLedgerExportV1(store, reportCcy, asOfEpochMs);
  return NextResponse.json({ ok: true, summary }, { status: 200 });
}