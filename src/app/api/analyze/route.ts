import { NextRequest, NextResponse } from "next/server";
import { buildEvidencePacket, ruleBasedCounterpoints } from "@/lib/evidence";
import { appendJournal } from "@/lib/journal";
import { adversarialMemo } from "@/lib/llm";
import { fundingDragVsOneR, positionSize } from "@/lib/sizing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      asset: string;
      coinId?: string;
      mint?: string;
      direction: "long" | "short";
      entry: number;
      invalidation: number;
      target?: number | null;
      equity: number;
      riskPct: number;
      thesis: string;
      wallet?: string | null;
      save?: boolean;
    };

    if (!body.asset || !body.direction || !(body.entry > 0) || !(body.equity > 0)) {
      return NextResponse.json({ error: "Invalid thesis input" }, { status: 400 });
    }

    const evidence = await buildEvidencePacket(body);
    const sizing = positionSize({
      equity: body.equity,
      riskPct: body.riskPct,
      entry: body.entry,
      invalidation: body.invalidation,
      target: body.target,
      direction: body.direction,
    });

    const fundingRaw = evidence.find((e) => e.id === "funding.latest_raw")?.value;
    const hourly =
      typeof fundingRaw === "number"
        ? fundingRaw / 100 // if CG reports percent points; keep also raw drag using raw
        : null;
    // Use raw as-is for drag estimate only if magnitude looks like a fraction (<0.01)
    const hourlyFraction =
      typeof fundingRaw === "number"
        ? Math.abs(fundingRaw) < 0.05
          ? fundingRaw
          : fundingRaw / 100
        : null;
    const drag =
      hourlyFraction != null
        ? fundingDragVsOneR(sizing.notional, hourlyFraction, 24, sizing.riskUsd)
        : null;

    const counterpoints = ruleBasedCounterpoints(evidence);
    const memo = await adversarialMemo(evidence, body.thesis);

    let journalId: string | null = null;
    if (body.save !== false) {
      const row = appendJournal({
        thesis: body.thesis,
        direction: body.direction,
        asset: body.asset,
        entry: body.entry,
        invalidation: body.invalidation,
        target: body.target,
        sizing,
        evidenceIds: evidence.map((e) => e.id),
        counterpoints,
        memoClaims: memo.claims,
      });
      journalId = row.id;
    }

    return NextResponse.json({
      evidence,
      sizing,
      fundingDragVsOneR_24h: drag,
      fundingNote:
        "CoinGecko derivatives funding_rate is used raw/as-reported; drag math treats values <0.05 as fractions else percent points/100.",
      counterpoints,
      memo,
      journalId,
      attribution: "Data provided by CoinGecko",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "unavailable" },
      { status: 502 },
    );
  }
}
