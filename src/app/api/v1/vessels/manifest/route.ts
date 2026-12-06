import { NextRequest, NextResponse } from 'next/server';
import {
  VslManifestLine,
  VslManifestRevRec,
  appendTerminalJournalV1,
  computeSimpleDigestV1,
  getTerminalStoreV1,
} from '@/lib/store/terminal-state-store';

export async function GET(req: NextRequest) {
  const vslId = req.nextUrl.searchParams.get('vslId') || '';
  const store = getTerminalStoreV1();
  const vsl = store.vessels[vslId];
  if (!vsl) {
    return NextResponse.json({ error: 'VESSEL_NOT_FOUND' }, { status: 404 });
  }
  const revisions = store.revisionsByVsl[vslId] || [];
  return NextResponse.json({
    vslId,
    phase: vsl.phase,
    latestSeq: revisions.length,
    revisions,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const vslId = String(body.vslId || '');
    const revTag = String(body.revTag || '').trim();
    const lines = Array.isArray(body.lines) ? (body.lines as VslManifestLine[]) : [];

    const store = getTerminalStoreV1();
    const vsl = store.vessels[vslId];
    if (!vsl) {
      return NextResponse.json({ error: 'VESSEL_NOT_FOUND' }, { status: 404 });
    }
    if (!revTag || lines.length === 0) {
      return NextResponse.json({ error: 'INVALID_MANIFEST_PAYLOAD' }, { status: 400 });
    }

    const prevList = store.revisionsByVsl[vslId] || [];
    const prevRev = prevList.length > 0 ? prevList[prevList.length - 1] : undefined;

    let unitDelta = 0;
    let hsChanged = false;
    const prevMap = new Map<string, VslManifestLine>();
    if (prevRev) {
      for (const l of prevRev.lines) prevMap.set(l.lineNo, l);
    }

    for (const curr of lines) {
      const old = prevMap.get(curr.lineNo);
      if (old) {
        unitDelta += curr.qtyUnits - old.qtyUnits;
        if (old.hsCode !== curr.hsCode) hsChanged = true;
      } else {
        unitDelta += curr.qtyUnits;
      }
    }

    const requiresReinspection = hsChanged || Math.abs(unitDelta) >= 50;
    let holdTriggered = false;
    const nowEpochMs = Number(body.nowEpochMs || Date.now());

    if (requiresReinspection && vsl.phase !== 'HELD') {
      vsl.phase = 'HELD';
      vsl.holdTag = 'MANIFEST_REINSPECTION_GATE';
      holdTriggered = true;
    }

    const nextSeq = prevList.length + 1;
    const linesDigest = computeSimpleDigestV1(JSON.stringify(lines));
    const revRec: VslManifestRevRec = {
      revSeq: nextSeq,
      revTag,
      vslId,
      submittedEpochMs: nowEpochMs,
      lines,
      linesDigest,
      holdTriggered,
    };

    if (!store.revisionsByVsl[vslId]) {
      store.revisionsByVsl[vslId] = [];
    }
    store.revisionsByVsl[vslId].push(revRec);

    appendTerminalJournalV1(store, {
      kindTag: 'MNF_REV_V1',
      entityId: revTag,
      vslId,
      ccy: vsl.accCcy,
      amtMicros: 0,
      tsEpochMs: nowEpochMs,
      payloadJson: JSON.stringify({ revSeq: nextSeq, linesDigest, requiresReinspection }),
    });

    if (holdTriggered) {
      appendTerminalJournalV1(store, {
        kindTag: 'MNF_HOLD_V1',
        entityId: `${revTag}:HOLD`,
        vslId,
        ccy: vsl.accCcy,
        amtMicros: 0,
        tsEpochMs: nowEpochMs,
        payloadJson: JSON.stringify({ revSeq: nextSeq, reason: 'MANIFEST_REINSPECTION_GATE' }),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        revision: revRec,
        requiresReinspection,
        phaseAfter: vsl.phase,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON_PAYLOAD' }, { status: 400 });
  }
}