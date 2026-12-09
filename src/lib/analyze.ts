import { checkCitations } from "./citation";
import { appendThesisFacts, evidenceItem, fetchEvidence, spotOf } from "./evidence";
import { fetchJupiterQuote, type JupiterQuote } from "./jupiter";
import { appendJournal } from "./journal";
import { completeMemo, llmConfigured, MEMO_SYSTEM, memoPrompt, parseMemo } from "./llm";
import { formatNum } from "./numbers";
import { evaluateRules } from "./rules";
import { fundingDragUsd, sizePosition } from "./sizing";
import type {
  AnalysisResult,
  EvidencePacket,
  JournalEntry,
  MemoOutcome,
  SizingResult,
  ThesisInput,
} from "./types";

export type AnalyzeDeps = {
  loadEvidence: (asset: string, wallet: string | null) => Promise<EvidencePacket>;
  quote: (input: {
    side: ThesisInput["side"];
    mint: string;
    decimals: number;
    notional: number;
    priceUsd: number;
  }) => Promise<JupiterQuote>;
  llmEnabled: () => boolean;
  complete: (system: string, user: string) => Promise<string>;
  saveJournal: (entry: JournalEntry) => Promise<void>;
};

function addSized(
  packet: EvidencePacket,
  id: string,
  label: string,
  value: number | null,
): EvidencePacket {
  if (value == null || !Number.isFinite(value)) return packet;
  return {
    ...packet,
    items: [...packet.items, evidenceItem({ id, source: "sizing", label, raw: formatNum(value) })],
  };
}

async function writeMemo(
  thesis: ThesisInput,
  packet: EvidencePacket,
  deps: AnalyzeDeps,
): Promise<MemoOutcome> {
  if (!deps.llmEnabled()) {
    return {
      status: "skipped",
      reason: "LLM_API_KEY is not set",
      memo: null,
      errors: [],
      attempts: 0,
    };
  }
  let errors: string[] = [];
  let sawException = false;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const raw = await deps.complete(MEMO_SYSTEM, memoPrompt(thesis, packet, errors));
      const memo = parseMemo(raw);
      const check = checkCitations(memo, packet);
      if (check.ok) return { status: "accepted", memo, errors: [], attempts: attempt };
      errors = check.errors;
      sawException = false;
    } catch (error) {
      errors = [error instanceof Error ? error.message : String(error)];
      sawException = true;
    }
  }
  if (sawException) return { status: "error", memo: null, errors, attempts: 2 };
  return { status: "rejected", memo: null, errors, attempts: 2 };
}

export async function analyzeThesis(
  thesis: ThesisInput,
  deps: AnalyzeDeps = {
    loadEvidence: fetchEvidence,
    quote: fetchJupiterQuote,
    llmEnabled: llmConfigured,
    complete: completeMemo,
    saveJournal: appendJournal,
  },
): Promise<AnalysisResult> {
  let packet = appendThesisFacts(await deps.loadEvidence(thesis.asset, thesis.wallet), thesis);
  const sized = sizePosition(thesis);
  const spot = spotOf(packet);
  if (spot) {
    const divergence = Math.abs(thesis.entry - spot.value) / spot.value;
    packet = {
      ...packet,
      items: [
        ...packet.items,
        evidenceItem({
          id: "derived.entry_spot_divergence",
          source: "derived",
          label: "entry spot divergence",
          raw: formatNum(divergence),
          extra: `entry=${formatNum(thesis.entry)}; spot=${spot.raw}`,
        }),
      ],
    };
  }

  const fundingItem = packet.items.find((item) => item.id === "deriv.primary.funding_rate");
  const fundingRate = typeof fundingItem?.value === "number" ? fundingItem.value : null;
  const funding = fundingRate == null ? null : fundingDragUsd(sized.notional, fundingRate, thesis.side);

  let jupiter: SizingResult["jupiter"] = null;
  const decimals = packet.asset.decimals;
  const priceUsd = spot?.value ?? null;
  if (decimals != null && priceUsd != null && priceUsd > 0) {
    try {
      const quote = await deps.quote({
        side: thesis.side,
        mint: packet.asset.mint,
        decimals,
        notional: sized.notional,
        priceUsd,
      });
      jupiter = {
        priceImpactPctPoints: quote.priceImpactPctPoints,
        priceImpactRatio: quote.priceImpactRatio,
        impactUsd: quote.impactUsd,
        inAmount: quote.inAmount,
        outAmount: quote.outAmount,
        inputMint: quote.inputMint,
        outputMint: quote.outputMint,
      };
    } catch (error) {
      packet = {
        ...packet,
        gaps: [
          ...packet.gaps,
          { source: "jupiter", error: error instanceof Error ? error.message : String(error) },
        ],
      };
    }
  } else {
    packet = {
      ...packet,
      gaps: [
        ...packet.gaps,
        {
          source: "jupiter",
          error: decimals == null ? "Token decimals unavailable" : "Spot price unavailable",
        },
      ],
    };
  }

  const sizing: SizingResult = {
    notional: sized.notional,
    riskUsd: sized.riskUsd,
    stopFrac: sized.stopFrac,
    stopPercent: sized.stopPercent,
    rewardRisk: sized.rewardRisk,
    fundingRate,
    fundingPayer: funding?.payer ?? null,
    fundingDragPerIntervalUsd: funding?.dragPerIntervalUsd ?? null,
    fundingDrag24hUsd: funding?.drag24hUsd ?? null,
    jupiter,
  };

  packet = addSized(packet, "sizing.notional", "notional", sizing.notional);
  packet = addSized(packet, "sizing.risk_usd", "risk usd", sizing.riskUsd);
  packet = addSized(packet, "sizing.stop_frac", "stop fraction", sizing.stopFrac);
  packet = addSized(packet, "sizing.stop_percent", "stop percent", sizing.stopPercent);
  packet = addSized(packet, "sizing.reward_risk", "reward risk", sizing.rewardRisk);
  packet = addSized(packet, "sizing.funding_rate", "funding rate", sizing.fundingRate);
  packet = addSized(packet, "sizing.funding_drag_per_interval", "funding drag per print", sizing.fundingDragPerIntervalUsd);
  packet = addSized(packet, "sizing.funding_drag_24h", "funding drag 24h", sizing.fundingDrag24hUsd);
  if (jupiter) {
    packet = addSized(packet, "sizing.jupiter_price_impact", "jupiter price impact points", jupiter.priceImpactPctPoints);
    packet = addSized(packet, "sizing.jupiter_impact_ratio", "jupiter impact ratio", jupiter.priceImpactRatio);
    packet = addSized(packet, "sizing.jupiter_impact_usd", "jupiter impact usd", jupiter.impactUsd);
  }

  const rules = evaluateRules(thesis, packet, sizing);
  const memo = await writeMemo(thesis, packet, deps);
  const journalId = crypto.randomUUID();
  await deps.saveJournal({
    id: journalId,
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
    rules: rules.map((rule) => ({ id: rule.id, severity: rule.severity, title: rule.title })),
    memoStatus: memo.status,
    memoSummary: memo.memo?.summary ?? null,
  });

  return { thesis, evidence: packet, sizing, rules, memo, journalId };
}
