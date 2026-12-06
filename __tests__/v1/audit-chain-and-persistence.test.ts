import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  appendTerminalJournalV1,
  getTerminalStoreV1,
  resetTerminalStoreV1,
} from '@/lib/store/terminal-state-store';
import { verifyTerminalJournalChainV1 } from '@/lib/audit/journal-chain-verifier';
import {
  persistJournalEntriesAtomicV1,
  readPersistedJournalLinesV1,
} from '@/lib/audit/vault-file-persister';

describe('Journal hash chain verification and atomic file persistence', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'berthline-jrn-'));
    resetTerminalStoreV1(path.join(tempDir, 'journal.ndjson'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('validates intact journal chain and detects tampered entry digest', () => {
    const store = getTerminalStoreV1();
    appendTerminalJournalV1(store, {
      kindTag: 'BRTH_ALLOC_V1',
      entityId: 'REQ_AUD_1',
      vslId: 'VSL_KANDLA_01',
      ccy: 'USD',
      amtMicros: 0,
      tsEpochMs: Date.UTC(2026, 0, 10, 8, 0, 0),
      payloadJson: JSON.stringify({ step: 1 }),
    });
    appendTerminalJournalV1(store, {
      kindTag: 'STTL_CLEAR_V1',
      entityId: 'CLR_AUD_1',
      vslId: 'VSL_KANDLA_01',
      ccy: 'USD',
      amtMicros: 5_000_000,
      tsEpochMs: Date.UTC(2026, 0, 10, 9, 0, 0),
      payloadJson: JSON.stringify({ cleared: 5_000_000 }),
    });

    const cleanAudit = verifyTerminalJournalChainV1(store);
    expect(cleanAudit.valid).toBe(true);
    expect(cleanAudit.totalEntries).toBe(2);

    store.journal[0].amtMicros = 999_999;
    const tamperedAudit = verifyTerminalJournalChainV1(store);
    expect(tamperedAudit.valid).toBe(false);
    expect(tamperedAudit.issues.some((i) => i.issueCode === 'DIGEST_MISMATCH')).toBe(true);
  });

  it('persists entries to disk and reads them back cleanly', () => {
    const store = getTerminalStoreV1();
    const entry = appendTerminalJournalV1(store, {
      kindTag: 'BNKR_DRAW_V1',
      entityId: 'DRW_DISK_1',
      vslId: 'VSL_BUSAN_02',
      ccy: 'EUR',
      amtMicros: 3_000_000,
      tsEpochMs: Date.UTC(2026, 1, 3, 12, 0, 0),
      payloadJson: JSON.stringify({ units: 50 }),
    });

    const writeRes = persistJournalEntriesAtomicV1(store, [entry]);
    expect(writeRes.persisted).toBe(true);
    expect(writeRes.linesWritten).toBe(1);

    const diskRows = readPersistedJournalLinesV1(store.jrnFilePath!);
    expect(diskRows.length).toBe(1);
    expect(diskRows[0].entityId).toBe('DRW_DISK_1');
  });
});