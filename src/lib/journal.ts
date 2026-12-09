import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { TRADE_OUTCOMES, type JournalEntry, type TradeOutcome } from "./types";

let chain: Promise<unknown> = Promise.resolve();

function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function journalPath(): string {
  return process.env.JOURNAL_PATH ?? path.join(process.cwd(), "data", "journal.json");
}

async function readUnlocked(): Promise<JournalEntry[]> {
  try {
    const raw = await readFile(/*turbopackIgnore: true*/ journalPath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function writeUnlocked(entries: JournalEntry[]): Promise<void> {
  const file = journalPath();
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ file, JSON.stringify(entries, null, 2));
}

export async function readJournal(): Promise<JournalEntry[]> {
  return locked(() => readUnlocked());
}

export async function appendJournal(entry: JournalEntry): Promise<void> {
  return locked(async () => {
    const current = await readUnlocked();
    current.unshift(entry);
    await writeUnlocked(current);
  });
}

export function isTradeOutcome(value: unknown): value is TradeOutcome {
  return typeof value === "string" && (TRADE_OUTCOMES as readonly string[]).includes(value);
}

export async function updateJournal(id: string, outcome: TradeOutcome): Promise<JournalEntry | null> {
  if (!isTradeOutcome(outcome)) throw new Error("Outcome must be open, stopped, target, or passed");
  return locked(async () => {
    const current = await readUnlocked();
    const index = current.findIndex((entry) => entry.id === id);
    if (index < 0) return null;
    const next = { ...current[index], outcome };
    current[index] = next;
    await writeUnlocked(current);
    return next;
  });
}

export async function upsertJournal(entry: JournalEntry): Promise<JournalEntry> {
  if (!entry || typeof entry.id !== "string" || entry.id.trim().length === 0) {
    throw new Error("Journal id is required");
  }
  if (entry.verdict != null && entry.verdict !== "block" && entry.verdict !== "watch" && entry.verdict !== "clear") {
    throw new Error("Verdict must be block, watch, or clear");
  }
  return locked(async () => {
    const current = await readUnlocked();
    const index = current.findIndex((row) => row.id === entry.id);
    if (index >= 0) current[index] = entry;
    else current.unshift(entry);
    await writeUnlocked(current);
    return entry;
  });
}

export async function deleteJournal(id: string): Promise<boolean> {
  return locked(async () => {
    const current = await readUnlocked();
    const next = current.filter((entry) => entry.id !== id);
    if (next.length === current.length) return false;
    await writeUnlocked(next);
    return true;
  });
}
