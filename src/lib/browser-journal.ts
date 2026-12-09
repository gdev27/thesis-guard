import type { JournalEntry } from "./types";

const KEY = "thesis-guard.journal.v1";

export function readLocalJournal(): JournalEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalJournal(entries: JournalEntry[]) {
  window.localStorage.setItem(KEY, JSON.stringify(entries.slice(0, 80)));
}

export function mergeJournals(local: JournalEntry[], remote: JournalEntry[]): JournalEntry[] {
  const map = new Map<string, JournalEntry>();
  for (const entry of remote) map.set(entry.id, entry);
  for (const entry of local) map.set(entry.id, entry);
  return [...map.values()].sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1));
}
