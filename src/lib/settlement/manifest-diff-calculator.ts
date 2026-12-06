import { VslManifestLine } from '@/lib/store/terminal-state-store';

export interface ManifestLineDeltaItemV1 {
  lineNo: string;
  changeKind: 'ADDED' | 'REMOVED' | 'MODIFIED' | 'UNCHANGED';
  qtyDelta: number;
  hsCodeChanged: boolean;
  skuChanged: boolean;
}

export interface ManifestDiffSummaryV1 {
  netQtyDelta: number;
  absQtyMoved: number;
  removedLineCount: number;
  anyHsChanged: boolean;
  requiresReinspection: boolean;
  items: ManifestLineDeltaItemV1[];
}

export function diffManifestLinesV1(
  prevLines: VslManifestLine[],
  nextLines: VslManifestLine[]
): ManifestDiffSummaryV1 {
  const prevMap = new Map<string, VslManifestLine>();
  for (const p of prevLines) {
    prevMap.set(p.lineNo, p);
  }

  const nextMap = new Map<string, VslManifestLine>();
  for (const n of nextLines) {
    nextMap.set(n.lineNo, n);
  }

  const items: ManifestLineDeltaItemV1[] = [];
  let netQtyDelta = 0;
  let absQtyMoved = 0;
  let removedLineCount = 0;
  let anyHsChanged = false;

  for (const [lineNo, prev] of prevMap.entries()) {
    if (!nextMap.has(lineNo)) {
      removedLineCount += 1;
      netQtyDelta -= prev.qtyUnits;
      absQtyMoved += Math.abs(prev.qtyUnits);
      items.push({
        lineNo,
        changeKind: 'REMOVED',
        qtyDelta: -prev.qtyUnits,
        hsCodeChanged: false,
        skuChanged: false,
      });
    }
  }

  for (const [lineNo, next] of nextMap.entries()) {
    const prev = prevMap.get(lineNo);
    if (!prev) {
      netQtyDelta += next.qtyUnits;
      absQtyMoved += Math.abs(next.qtyUnits);
      items.push({
        lineNo,
        changeKind: 'ADDED',
        qtyDelta: next.qtyUnits,
        hsCodeChanged: false,
        skuChanged: false,
      });
      continue;
    }

    const qtyDelta = next.qtyUnits - prev.qtyUnits;
    const hsCodeChanged = prev.hsCode !== next.hsCode;
    const skuChanged = prev.cargoSku !== next.cargoSku;
    const changed = qtyDelta !== 0 || hsCodeChanged || skuChanged;

    if (hsCodeChanged) anyHsChanged = true;
    netQtyDelta += qtyDelta;
    absQtyMoved += Math.abs(qtyDelta);

    items.push({
      lineNo,
      changeKind: changed ? 'MODIFIED' : 'UNCHANGED',
      qtyDelta,
      hsCodeChanged,
      skuChanged,
    });
  }

  const requiresReinspection =
    anyHsChanged || Math.abs(netQtyDelta) >= 50 || removedLineCount >= 2;

  return {
    netQtyDelta,
    absQtyMoved,
    removedLineCount,
    anyHsChanged,
    requiresReinspection,
    items,
  };
}