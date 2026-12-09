import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { checkCitations } from "@/lib/citation";
import { appendThesisFacts, fetchEvidence, numericItem, spotOf } from "@/lib/evidence";
import { appendJournal } from "@/lib/journal";
import { fetchJupiterQuote } from "@/lib/jupiter";
import {
  MEMO_SYSTEM,
  completeMemo,
  llmConfigured,
  memoPrompt,
  parseMemo,
} from "@/lib/llm";
import { evaluateRules } from "@/lib/rules";
import { fundingDragUsd, sizePosition } from "@/lib/sizing";
import type {
  AnalysisResult,
  JournalEntry,
  MemoOutcome,
  SizingResult,
  ThesisInput,
} from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      asset: string;
      direction?: "long" | "short";
      side?: "long" | "short";
      entry: number;
      invalidation: number;
      target?: number | null;
      equity: number;
      riskPct?: number;
      riskPercent?: number;
      thesis: string;
      wallet?: string | null;
      save?: boolean;
    };

    const side = body.side ?? body.direction;
    const riskPercent =
      body.riskPercent ??
      (body.riskPct != null ? (body.riskPct > 1 ? body.riskPct : body.riskPct * 100) : 0);
    const riskPct = riskPercent / 100;

    if (!body.asset || !side || !(body.entry > 0) || !(body.equity > 0) || !(riskPct > 0)) {
      return NextResponse.json({ error: "Invalid thesis input" }, { status: 400 });
    }

    const thesis: ThesisInput = {
      asset: body.asset,
      side,
      entry: Number(body.entry),
      invalidation: Number(body.invalidation),
      target: body.target != null && `${body.target}` !== "" ? Number(body.target) : null,
      equity: Number(body.equity),
      riskPct,
      riskPercent,
      thesis: body.thesis ?? "",
      wallet: body.wallet ?? null,
    };

    let packet = await fetchEvidence(thesis.asset, thesis.wallet);
    packet = appendThesisFacts(packet, thesis);

    const sized = sizePosition({
      equity: thesis.equity,
      riskPct: thesis.riskPct,
      entry: thesis.entry,
      invalidation: thesis.invalidation,
      target: thesis.target,
    });

    const fundingRate = numericItem(packet, "deriv.primary.funding_rate");
    const drag =
      fundingRate != null ? fundingDragUsd(sized.notional, fundingRate, thesis.side) : null;

    let jupiter: SizingResult["jupiter"] = null;
    try {
      const spot = spotOf(packet)?.value ?? thesis.entry;
      const quote = await fetchJupiterQuote({
        side: thesis.side,
        mint: packet.asset.mint,
        decimals: packet.asset.decimals ?? 9,
        notional: sized.notional,
        priceUsd: spot,
      });
      jupiter = quote;
    } catch {
      jupiter = null;
    }

    const sizing: SizingResult = {
      ...sized,
      fundingRate,
      fundingPayer: drag?.payer ?? null,
      fundingDragPerIntervalUsd: drag?.dragPerIntervalUsd ?? null,
      fundingDrag24hUsd: drag?.drag24hUsd ?? null,
      jupiter,
    };

    const rules = evaluateRules(thesis, packet, sizing);

    let memo: MemoOutcome;
    if (!llmConfigured()) {
      memo = {
        status: "skipped",
        reason: "LLM_API_KEY not set — rule panel + sizing still active",
        memo: null,
        errors: [],
        attempts: 0,
      };
    } else {
      const errors: string[] = [];
      let attempts = 0;
      let accepted = null as ReturnType<typeof parseMemo> | null;
      for (let i = 0; i < 2; i++) {
        attempts += 1;
        try {
          const raw = await completeMemo(MEMO_SYSTEM, memoPrompt(thesis, packet, errors));
          const draft = parseMemo(raw);
          const check = checkCitations(draft, packet);
          if (check.ok) {
            accepted = draft;
            errors.length = 0;
            break;
          }
          errors.splice(0, errors.length, ...check.errors);
        } catch (e) {
          errors.splice(0, errors.length, e instanceof Error ? e.message : "llm_error");
        }
      }
      memo = accepted
        ? { status: "accepted", memo: accepted, errors: [], attempts }
        : { status: "rejected", memo: null, errors, attempts };
    }

    let journalId: string | null = null;
    if (body.save !== false) {
      const entry: JournalEntry = {
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        asset: thesis.asset,
        symbol: packet.asset.symbol,
        side: thesis.side,
        entry: thesis.entry,
        invalidation: thesis.invalidation,
        target: thesis.target,
        equity: thesis.equity,
        riskPercent: thesis.riskPercent,
        thesis: thesis.thesis,
        wallet: thesis.wallet,
        notional: sizing.notional,
        fundingDrag24hUsd: sizing.fundingDrag24hUsd,
        jupiterImpactUsd: sizing.jupiter?.impactUsd ?? null,
        rules: rules.map((r) => ({ id: r.id, severity: r.severity, title: r.title })),
        memoStatus: memo.status,
        memoSummary: memo.memo?.summary ?? null,
      };
      await appendJournal(entry);
      journalId = entry.id;
    }

    const result: AnalysisResult = {
      thesis,
      evidence: packet,
      sizing,
      rules,
      memo,
      journalId: journalId ?? "",
    };

    return NextResponse.json({
      ...result,
      evidence: packet.items,
      evidencePacket: packet,
      counterpoints: rules.map((r) => `${r.severity.toUpperCase()}: ${r.title} — ${r.detail}`),
      memo: {
        status: memo.status,
        claims:
          memo.memo?.claims.map((c) => ({
            text: c.text,
            evidenceIds: c.citations,
          })) ?? [],
        summary: memo.memo?.summary ?? null,
        errors: "errors" in memo ? memo.errors : [],
      },
      fundingDragVsOneR_24h:
        sizing.fundingDrag24hUsd != null && sizing.riskUsd > 0
          ? Math.abs(sizing.fundingDrag24hUsd) / sizing.riskUsd
          : null,
      attribution: "Data provided by CoinGecko",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "unavailable" },
      { status: 502 },
    );
  }
}
