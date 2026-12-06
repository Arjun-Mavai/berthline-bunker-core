import fs from 'node:fs';
import path from 'node:path';
import { TrmlJrnEntry, TrmlStoreSnapshot } from '@/lib/store/terminal-state-store';

export interface JournalPersistResultV1 {
  persisted: boolean;
  filePath?: string;
  linesWritten: number;
  errorCode?: string;
}

export function persistJournalEntriesAtomicV1(
  store: TrmlStoreSnapshot,
  entries: TrmlJrnEntry[]
): JournalPersistResultV1 {
  const filePath = store.jrnFilePath;
  if (!filePath || !filePath.trim()) {
    return { persisted: true, linesWritten: entries.length };
  }
  if (entries.length === 0) {
    return { persisted: true, filePath, linesWritten: 0 };
  }

  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
    fs.appendFileSync(filePath, serialized, { encoding: 'utf8' });
    return { persisted: true, filePath, linesWritten: entries.length };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || 'JOURNAL_WRITE_FAILED')
        : 'JOURNAL_WRITE_FAILED';
    return { persisted: false, filePath, linesWritten: 0, errorCode: code };
  }
}

export function readPersistedJournalLinesV1(filePath: string): TrmlJrnEntry[] {
  if (!fs.existsSync(filePath)) return [];
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parsed: TrmlJrnEntry[] = [];
  for (const line of lines) {
    parsed.push(JSON.parse(line) as TrmlJrnEntry);
  }
  return parsed;
}