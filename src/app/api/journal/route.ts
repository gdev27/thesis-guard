import { NextResponse } from "next/server";
import { deleteJournal, isTradeOutcome, readJournal, updateJournal, upsertJournal } from "@/lib/journal";
import type { JournalEntry, VerdictLevel } from "@/lib/types";

export async function GET() {
  try {
    const entries = await readJournal();
    return NextResponse.json({ entries, attribution: "Data provided by CoinGecko" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Journal unavailable";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function asVerdict(value: unknown): VerdictLevel | null {
  return value === "block" || value === "watch" || value === "clear" ? value : null;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const record = body && typeof body === "object" && "entry" in body ? (body.entry as unknown) : null;
  if (!record || typeof record !== "object") {
    return NextResponse.json({ error: "Journal entry is required" }, { status: 400 });
  }
  const entry = record as JournalEntry;
  if (typeof entry.id !== "string" || !entry.id.trim()) {
    return NextResponse.json({ error: "Journal id is required" }, { status: 400 });
  }
  if (asVerdict(entry.verdict) == null && entry.verdict != null) {
    return NextResponse.json({ error: "Verdict must be block, watch, or clear" }, { status: 400 });
  }
  if (typeof entry.thesis === "string" && entry.thesis.length > 4000) {
    return NextResponse.json({ error: "Thesis is too long" }, { status: 400 });
  }
  try {
    const saved = await upsertJournal(entry);
    return NextResponse.json({ entry: saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Journal write failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Expected a JSON object" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) return NextResponse.json({ error: "Journal id is required" }, { status: 400 });
  if (!isTradeOutcome(record.outcome)) {
    return NextResponse.json({ error: "Outcome must be open, stopped, target, or passed" }, { status: 400 });
  }
  try {
    const entry = await updateJournal(id, record.outcome);
    if (!entry) return NextResponse.json({ error: "Journal entry not found" }, { status: 404 });
    return NextResponse.json({ entry });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Journal update failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) return NextResponse.json({ error: "Journal id is required" }, { status: 400 });
  try {
    const removed = await deleteJournal(id);
    if (!removed) return NextResponse.json({ error: "Journal entry not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Journal delete failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
