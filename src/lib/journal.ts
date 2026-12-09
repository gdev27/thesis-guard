import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { JournalEntry } from "./types";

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

export async function readJournal(): Promise<JournalEntry[]> {
  return locked(async () => {
    try {
      const raw = await readFile(/*turbopackIgnore: true*/ journalPath(), "utf8");
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  });
}

export async function appendJournal(entry: JournalEntry): Promise<void> {
  return locked(async () => {
    const file = journalPath();
    await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    let current: JournalEntry[] = [];
    try {
      const raw = await readFile(/*turbopackIgnore: true*/ file, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) current = parsed as JournalEntry[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    current.unshift(entry);
    await writeFile(/*turbopackIgnore: true*/ file, JSON.stringify(current, null, 2));
  });
}
