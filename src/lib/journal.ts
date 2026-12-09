import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export type JournalEntry = {
  id: string;
  createdAt: string;
  thesis: string;
  direction: string;
  asset: string;
  entry: number;
  invalidation: number;
  target?: number | null;
  sizing: unknown;
  evidenceIds: string[];
  counterpoints: string[];
  memoClaims?: unknown;
  walletPnl?: unknown;
};

const DIR = join(process.cwd(), "data");
const FILE = join(DIR, "journal.json");

function readAll(): JournalEntry[] {
  if (!existsSync(FILE)) return [];
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as JournalEntry[];
  } catch {
    return [];
  }
}

function writeAll(rows: JournalEntry[]) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(rows, null, 2));
}

export function listJournal() {
  return readAll().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function appendJournal(entry: Omit<JournalEntry, "id" | "createdAt">) {
  const rows = readAll();
  const full: JournalEntry = {
    ...entry,
    id: `j_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  rows.push(full);
  writeAll(rows);
  return full;
}

export function attachWalletPnl(id: string, pnl: unknown) {
  const rows = readAll();
  const idx = rows.findIndex((r) => r.id === id);
  if (idx < 0) return null;
  rows[idx] = { ...rows[idx], walletPnl: pnl };
  writeAll(rows);
  return rows[idx];
}
