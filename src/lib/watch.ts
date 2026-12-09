import { spotOf } from "./evidence";
import { formatNum } from "./numbers";
import type { AnalysisResult, JournalEntry, VerdictLevel, WatchFingerprint } from "./types";

export type StagedReduce = {
  reason: string;
  /** Jupiter side that shrinks the position. A long is reduced by selling the token. */
  side: "long" | "short";
  positionSide: "long" | "short";
  mint: string;
  symbol: string;
  decimals: number;
  notional: number;
  priceUsd: number;
  coinAmount: number;
  summary: string;
};

export function toJournalEntry(result: AnalysisResult, id = result.journalId): JournalEntry {
  const { thesis, evidence, sizing, rules, memo, desk } = result;
  return {
    id,
    createdAt: new Date().toISOString(),
    asset: thesis.asset,
    symbol: evidence.asset.symbol,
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
    verdict: desk.level,
    verdictReason: desk.reason,
    positionSentence: desk.positionSentence,
    explainedRules: desk.rules,
    walletBook: desk.wallet,
    outcome: "open",
    fingerprint: fingerprintOf(result),
  };
}

export function fingerprintOf(result: AnalysisResult): WatchFingerprint {
  const spot = spotOf(result.evidence);
  return {
    verdict: result.desk.level,
    blockIds: result.rules
      .filter((rule) => rule.severity === "block")
      .map((rule) => rule.id)
      .sort(),
    spot: spot ? formatNum(spot.value) : null,
  };
}

export function sameFingerprint(left: WatchFingerprint, right: WatchFingerprint): boolean {
  return (
    left.verdict === right.verdict &&
    left.spot === right.spot &&
    left.blockIds.join("\n") === right.blockIds.join("\n")
  );
}

export function isWatchFingerprint(value: unknown): value is WatchFingerprint {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const verdict = record.verdict;
  const spotOk = record.spot == null || typeof record.spot === "string";
  return (
    (verdict === "block" || verdict === "watch" || verdict === "clear") &&
    Array.isArray(record.blockIds) &&
    record.blockIds.every((id) => typeof id === "string") &&
    spotOk
  );
}

export function decisionNote(previous: VerdictLevel, next: WatchFingerprint, priorSpot: string | null): string {
  const spotBit =
    priorSpot === next.spot
      ? "Spot is unchanged."
      : `Spot moved from ${priorSpot ?? "missing"} to ${next.spot ?? "missing"}.`;
  if (previous === next.verdict) {
    return `${spotBit} Verdict stayed ${next.verdict}. Blocking checks: ${next.blockIds.join(", ") || "none"}.`;
  }
  return `Verdict moved from ${previous} to ${next.verdict}. ${spotBit} Blocking checks: ${next.blockIds.join(", ") || "none"}.`;
}

export function stageReduce(result: AnalysisResult): StagedReduce | null {
  if (result.desk.level !== "block") return null;
  const crossed = result.rules.find((rule) => rule.id === "spot_vs_stop" && rule.severity === "block");
  const pool = result.rules.find((rule) => rule.id === "pool_liquidity" && rule.severity === "block");
  const reason = crossed?.title ?? pool?.title;
  if (!reason) return null;
  const spot = spotOf(result.evidence);
  const decimals = result.evidence.asset.decimals;
  if (!spot || !(spot.value > 0) || decimals == null) return null;
  const coinAmount = result.sizing.notional / spot.value;
  if (!(coinAmount > 0)) return null;
  const positionSide = result.thesis.side;
  const side = positionSide === "long" ? "short" : "long";
  const verb = positionSide === "long" ? "Sell" : "Buy back";
  return {
    reason,
    side,
    positionSide,
    mint: result.evidence.asset.mint,
    symbol: result.evidence.asset.symbol,
    decimals,
    notional: result.sizing.notional,
    priceUsd: spot.value,
    coinAmount,
    summary: `${verb} about ${formatNum(coinAmount)} ${result.evidence.asset.symbol} on Jupiter. Signing does not send it.`,
  };
}
