import { NextResponse } from "next/server";
import { analyzeThesis } from "@/lib/analyze";
import { parseThesisBody } from "@/lib/thesis";
import { decisionNote, isWatchFingerprint, sameFingerprint, stageReduce, fingerprintOf } from "@/lib/watch";

function normalizeBody(body: Record<string, unknown>): unknown {
  const record = { ...body };
  if (record.side == null && (record.direction === "long" || record.direction === "short")) {
    record.side = record.direction;
  }
  if (record.riskPercent == null && record.riskPct != null) {
    const pct = Number(record.riskPct);
    record.riskPercent = Number.isFinite(pct) && pct > 0 && pct <= 1 ? pct * 100 : pct;
  }
  if (typeof record.asset === "string") {
    const asset = record.asset.trim().toLowerCase();
    if (asset === "solana" || asset === "sol" || asset === "wsol") record.asset = "SOL";
  }
  return record;
}

export async function POST(request: Request) {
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
  let thesis;
  try {
    thesis = parseThesisBody(normalizeBody(record));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid thesis";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const previous = isWatchFingerprint(record.fingerprint) ? record.fingerprint : null;
  try {
    const result = await analyzeThesis(thesis, undefined, { persist: false });
    const fingerprint = fingerprintOf(result);
    const unchanged = previous != null && sameFingerprint(previous, fingerprint);
    const note =
      previous == null
        ? "First watch pass."
        : unchanged
          ? "Unchanged. Verdict, blocking checks, and spot match the last pass."
          : decisionNote(previous.verdict, fingerprint, previous.spot);
    return NextResponse.json({
      unchanged,
      note,
      fingerprint,
      result,
      stage: unchanged ? null : stageReduce(result),
      attribution: "Data provided by CoinGecko",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Watch failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
