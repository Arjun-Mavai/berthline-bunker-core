import {
  PortCcyCode,
  TrmlJrnEntry,
  TrmlStoreSnapshot,
  computeSimpleDigestV1,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';

export interface JournalChainIssueV1 {
  seqNo: number;
  issueCode:
    | 'NON_CONTIGUOUS_SEQ'
    | 'BROKEN_PREV_HASH'
    | 'DIGEST_MISMATCH'
    | 'NEGATIVE_AMOUNT_ENTRY';
  detail: string;
}

export interface JournalChainAuditReportV1 {
  valid: boolean;
  totalEntries: number;
  vslFilter?: string;
  issues: JournalChainIssueV1[];
  totalsByCcy: Record<PortCcyCode, number>;
  lastHashHex: string;
}

export function recomputeJournalEntryHashV1(entry: TrmlJrnEntry): string {
  const rawCanonical = `${entry.seqNo}|${entry.kindTag}|${entry.entityId}|${entry.vslId}|${entry.ccy}|${entry.amtMicros}|${entry.tsEpochMs}|${entry.payloadJson}|${entry.prevHashHex}`;
  return computeSimpleDigestV1(rawCanonical);
}

export function verifyTerminalJournalChainV1(
  store: TrmlStoreSnapshot,
  vslFilter?: string,
  targetCcy: PortCcyCode = 'USD'
): JournalChainAuditReportV1 {
  const issues: JournalChainIssueV1[] = [];
  const totalsByCcy: Record<PortCcyCode, number> = {
    USD: 0,
    EUR: 0,
    SGD: 0,
    JPY: 0,
    INR: 0,
  };

  let expectedPrevHash = '0000000000000000';
  let expectedSeq = 1;
  let lastHashHex = expectedPrevHash;

  for (let i = 0; i < store.journal.length; i += 1) {
    const item = store.journal[i];
    if (item.seqNo !== expectedSeq) {
      issues.push({
        seqNo: item.seqNo,
        issueCode: 'NON_CONTIGUOUS_SEQ',
        detail: `Expected seqNo ${expectedSeq}, got ${item.seqNo}`,
      });
    }
    if (item.prevHashHex !== expectedPrevHash) {
      issues.push({
        seqNo: item.seqNo,
        issueCode: 'BROKEN_PREV_HASH',
        detail: `Expected prevHashHex ${expectedPrevHash}, got ${item.prevHashHex}`,
      });
    }
    const recomputed = recomputeJournalEntryHashV1(item);
    if (recomputed !== item.entryHashHex) {
      issues.push({
        seqNo: item.seqNo,
        issueCode: 'DIGEST_MISMATCH',
        detail: `Expected digest ${recomputed}, got ${item.entryHashHex}`,
      });
    }
    if (item.amtMicros < 0) {
      issues.push({
        seqNo: item.seqNo,
        issueCode: 'NEGATIVE_AMOUNT_ENTRY',
        detail: `Negative amount ${item.amtMicros} on seqNo ${item.seqNo}`,
      });
    }

    expectedSeq += 1;
    expectedPrevHash = item.entryHashHex;
    lastHashHex = item.entryHashHex;

    if (!vslFilter || item.vslId === vslFilter) {
      const converted = convertPortMicrosV1(item.amtMicros, item.ccy, targetCcy);
      totalsByCcy[item.ccy] = (totalsByCcy[item.ccy] || 0) + converted;
    }
  }

  return {
    valid: issues.length === 0,
    totalEntries: store.journal.length,
    vslFilter,
    issues,
    totalsByCcy,
    lastHashHex,
  };
}