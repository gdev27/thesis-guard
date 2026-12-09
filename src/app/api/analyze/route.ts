import { NextResponse } from "next/server";
import { analyzeThesis } from "@/lib/analyze";
import { parseThesisBody } from "@/lib/thesis";

function normalizeBody(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const record = { ...(body as Record<string, unknown>) };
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

  let thesis;
  try {
    thesis = parseThesisBody(normalizeBody(body));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid thesis";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    const result = await analyzeThesis(thesis);
    return NextResponse.json({
      ...result,
      attribution: "Data provided by CoinGecko",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analysis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
