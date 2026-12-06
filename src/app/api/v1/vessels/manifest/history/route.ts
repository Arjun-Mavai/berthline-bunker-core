import { NextRequest, NextResponse } from 'next/server';
import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';

export async function GET(req: NextRequest) {
  const vslId = (req.nextUrl.searchParams.get('vslId') || '').trim();
  const store = getTerminalStoreV1();

  if (!vslId) {
    const allByVessel = Object.keys(store.revisionsByVsl).map((id) => ({
      vslId: id,
      phase: store.vessels[id]?.phase || 'UNKNOWN',
      revisionCount: (store.revisionsByVsl[id] || []).length,
    }));
    return NextResponse.json({ ok: true, vessels: allByVessel }, { status: 200 });
  }

  const vsl = store.vessels[vslId];
  if (!vsl) {
    return NextResponse.json({ error: 'VESSEL_NOT_FOUND' }, { status: 404 });
  }

  const revisions = store.revisionsByVsl[vslId] || [];
  const holdEvents = store.journal.filter(
    (j) => j.vslId === vslId && (j.kindTag === 'MNF_REV_V1' || j.kindTag === 'MNF_HOLD_V1')
  );

  return NextResponse.json(
    {
      ok: true,
      vslId,
      phase: vsl.phase,
      holdTag: vsl.holdTag || null,
      latestSeq: revisions.length,
      revisions,
      manifestJournalEvents: holdEvents,
    },
    { status: 200 }
  );
}