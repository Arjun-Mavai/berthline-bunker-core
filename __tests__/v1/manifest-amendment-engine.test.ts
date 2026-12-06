import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import {
  sanitizeManifestLinesV1,
  submitManifestAmendmentV1,
} from '@/lib/customs/manifest-amendment-engine';
import { releaseManifestOrQuarantineHoldV1 } from '@/lib/customs/manifest-hold-auditor';
import { verifyTerminalJournalChainV1 } from '@/lib/audit/journal-chain-verifier';

describe('Manifest amendment engine, re-inspection gate, and atomic disk persistence', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'berthline-mnd-'));
    resetTerminalStoreV1(path.join(tmpDir, 'mnd-journal.ndjson'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('trims valid fields, rejects duplicate line numbers, and blocks over 500 lines', () => {
    const clean = sanitizeManifestLinesV1([
      {
        lineNo: '  LN_A  ',
        hsCode: ' 2710.19 ',
        cargoSku: ' SKU_100 ',
        qtyUnits: 25,
        unitValMicros: 500_000,
        ccy: 'USD',
      },
    ]);
    expect(clean.ok).toBe(true);
    expect(clean.lines[0].lineNo).toBe('LN_A');
    expect(clean.lines[0].hsCode).toBe('2710.19');

    const dup = sanitizeManifestLinesV1([
      { lineNo: 'LN_1', hsCode: '2710.19', cargoSku: 'S1', qtyUnits: 10, unitValMicros: 100_000, ccy: 'USD' },
      { lineNo: 'LN_1', hsCode: '2710.19', cargoSku: 'S2', qtyUnits: 12, unitValMicros: 100_000, ccy: 'USD' },
    ]);
    expect(dup.ok).toBe(false);
    expect(dup.code).toBe('DUPLICATE_LINE_NO');

    const over500 = Array.from({ length: 501 }, (_, idx) => ({
      lineNo: `L_${idx + 1}`,
      hsCode: '2710.19',
      cargoSku: `SKU_${idx + 1}`,
      qtyUnits: 1,
      unitValMicros: 100_000,
      ccy: 'USD' as const,
    }));
    const bigRes = sanitizeManifestLinesV1(over500);
    expect(bigRes.ok).toBe(false);
    expect(bigRes.code).toBe('INVALID_LINE_COUNT');
  });

  it('transitions OPEN to HELD on threshold breach, avoids duplicate hold while held, and allows re-hold after release', () => {
    const store = getTerminalStoreV1();
    const t0 = Date.UTC(2026, 0, 11, 8, 0, 0);

    const first = submitManifestAmendmentV1(store, {
      vslId: 'VSL_KANDLA_01',
      revTag: 'REV_M2',
      nowEpochMs: t0,
      lines: [
        { lineNo: 'LN_01', hsCode: '2710.19', cargoSku: 'SKU_FUEL_90', qtyUnits: 175, unitValMicros: 600_000, ccy: 'USD' },
        { lineNo: 'LN_02', hsCode: '8479.89', cargoSku: 'SKU_PUMP_12', qtyUnits: 45, unitValMicros: 400_000, ccy: 'USD' },
      ],
    });
    expect(first.ok).toBe(true);
    expect(first.code).toBe('AMENDED_AND_HELD');
    expect(first.phaseAfter).toBe('HELD');

    const secondWhileHeld = submitManifestAmendmentV1(store, {
      vslId: 'VSL_KANDLA_01',
      revTag: 'REV_M3',
      nowEpochMs: t0 + 1000,
      lines: [
        { lineNo: 'LN_01', hsCode: '2710.20', cargoSku: 'SKU_FUEL_90', qtyUnits: 175, unitValMicros: 600_000, ccy: 'USD' },
        { lineNo: 'LN_02', hsCode: '8479.89', cargoSku: 'SKU_PUMP_12', qtyUnits: 45, unitValMicros: 400_000, ccy: 'USD' },
      ],
    });
    expect(secondWhileHeld.ok).toBe(true);
    expect(secondWhileHeld.code).toBe('AMENDED');
    expect(secondWhileHeld.phaseAfter).toBe('HELD');

    const release = releaseManifestOrQuarantineHoldV1(store, {
      vslId: 'VSL_KANDLA_01',
      inspectorId: 'INSP_KDL_04',
      releaseNote: 'Verified manifest lines with customs officer',
      nowEpochMs: t0 + 2000,
    });
    expect(release.ok).toBe(true);
    expect(release.phaseAfter).toBe('BERTHED');

    const reHold = submitManifestAmendmentV1(store, {
      vslId: 'VSL_KANDLA_01',
      revTag: 'REV_M4',
      nowEpochMs: t0 + 3000,
      lines: [
        { lineNo: 'LN_01', hsCode: '2710.20', cargoSku: 'SKU_FUEL_90', qtyUnits: 250, unitValMicros: 600_000, ccy: 'USD' },
        { lineNo: 'LN_02', hsCode: '8479.89', cargoSku: 'SKU_PUMP_12', qtyUnits: 45, unitValMicros: 400_000, ccy: 'USD' },
      ],
    });
    expect(reHold.ok).toBe(true);
    expect(reHold.code).toBe('AMENDED_AND_HELD');
    expect(reHold.phaseAfter).toBe('HELD');

    const chain = verifyTerminalJournalChainV1(store);
    expect(chain.valid).toBe(true);
  });

  it('rolls back journal in memory if disk write fails and succeeds on retry', () => {
    const store = getTerminalStoreV1();
    const t0 = Date.UTC(2026, 0, 11, 9, 0, 0);

    // Point journal path at a directory so appendFileSync fails with EISDIR
    store.jrnFilePath = tmpDir;
    const beforeJournalLen = store.journal.length;

    const failed = submitManifestAmendmentV1(store, {
      vslId: 'VSL_KANDLA_01',
      revTag: 'REV_FAIL_DISK',
      nowEpochMs: t0,
      lines: [
        { lineNo: 'LN_01', hsCode: '2710.19', cargoSku: 'SKU_FUEL_90', qtyUnits: 120, unitValMicros: 600_000, ccy: 'USD' },
      ],
    });
    expect(failed.ok).toBe(false);
    expect(failed.code).toBe('JOURNAL_COMMIT_FAILED');
    expect(store.journal.length).toBe(beforeJournalLen);
    expect(store.vessels.VSL_KANDLA_01.phase).toBe('BERTHED');

    // Fix path to a valid file and retry with same revTag
    store.jrnFilePath = path.join(tmpDir, 'recovered.ndjson');
    const retried = submitManifestAmendmentV1(store, {
      vslId: 'VSL_KANDLA_01',
      revTag: 'REV_FAIL_DISK',
      nowEpochMs: t0 + 500,
      lines: [
        { lineNo: 'LN_01', hsCode: '2710.19', cargoSku: 'SKU_FUEL_90', qtyUnits: 120, unitValMicros: 600_000, ccy: 'USD' },
      ],
    });
    expect(retried.ok).toBe(true);
    expect(store.journal.length).toBe(beforeJournalLen + 1);
  });
});