import { findItem, numericItem } from "./evidence";
import type {
  Desk,
  EvidenceItem,
  EvidencePacket,
  ExplainedRule,
  RuleFinding,
  SizingResult,
  ThesisInput,
  VerdictLevel,
  WalletBook,
} from "./types";

const GROUP_ORDER = [
  { id: "price", label: "Price" },
  { id: "funding", label: "Funding" },
  { id: "safety", label: "Token safety" },
  { id: "pool", label: "Pool" },
  { id: "wallet", label: "Your wallet" },
  { id: "math", label: "Position math" },
  { id: "other", label: "Other" },
] as const;

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const digits = abs > 0 && abs < 0.01 ? 6 : 2;
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
}

function trimNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function policyNumber(packet: EvidencePacket, id: string, fallback: number): number {
  return numericItem(packet, id) ?? fallback;
}

export function positionSentence(thesis: ThesisInput, sizing: SizingResult): string {
  return `This size loses ${formatUsd(sizing.riskUsd)} if price reaches ${formatUsd(thesis.invalidation)}.`;
}

function joinClauses(clauses: string[]): string {
  const clean = clauses.map((clause) => clause.trim()).filter(Boolean);
  if (clean.length === 0) return "a check failed";
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")}, and ${clean[clean.length - 1]}`;
}

export function clauseFor(rule: Pick<RuleFinding, "id" | "severity" | "title">): string {
  if (rule.id === "invalidation_side") return "the stop is on the wrong side of entry";
  if (rule.id === "risk_budget") return rule.severity === "block" ? "the risk is above 5%" : "the risk is above 2%";
  if (rule.id === "entry_vs_spot") {
    return rule.title === "Spot price missing" ? "spot price is missing" : "entry is away from spot";
  }
  if (rule.id === "spot_vs_stop") return "spot has crossed the invalidation";
  if (rule.id === "funding") {
    if (rule.title.includes("unavailable")) return "funding is unknown";
    return rule.severity === "block" ? "a day of funding costs more than the risk budget" : "funding costs this side";
  }
  if (rule.id === "jupiter_impact") {
    if (rule.title.includes("unavailable")) return "the cost of getting in is unknown";
    return rule.severity === "block" ? "getting in costs more than the risk budget" : "getting in is expensive";
  }
  if (rule.id === "holders") return "top holders are concentrated";
  if (rule.id === "developer_holding") return "the developer still holds a large share";
  if (rule.id === "honeypot") {
    return rule.severity === "block" ? "the token is flagged as a honeypot" : "the honeypot check is inconclusive";
  }
  if (rule.id === "token.mint_authority") return "mint authority is still set";
  if (rule.id === "token.freeze_authority") return "freeze authority is still set";
  if (rule.id === "gt_score") return "the GeckoTerminal score is low";
  if (rule.id === "target_side") return "the target is not beyond entry";
  if (rule.id === "reward_risk") {
    return rule.severity === "block" ? "the target pays less than the stop" : "the target is tight versus the stop";
  }
  if (rule.id === "pool_liquidity") {
    if (rule.title.includes("unavailable")) return "pool reserves are missing";
    return rule.severity === "block" ? "the pool is smaller than the position" : "the pool is thin versus the position";
  }
  if (rule.id === "insights_risk") {
    return rule.title.includes("unavailable") ? "insights are missing" : "an insight flags theft or impersonation";
  }
  if (rule.id === "wallet_book") {
    return "you are already down more on this token than this trade is allowed to lose";
  }
  return rule.title.replace(/\.$/, "").toLowerCase();
}

export function aggregateVerdict(rules: Array<Pick<RuleFinding, "id" | "severity" | "title">>): {
  level: VerdictLevel;
  reason: string;
} {
  const blocks = rules.filter((rule) => rule.severity === "block");
  const watches = rules.filter((rule) => rule.severity === "warn");
  if (blocks.length) {
    return { level: "block", reason: `Blocked because ${joinClauses(blocks.map(clauseFor))}.` };
  }
  if (watches.length) {
    return { level: "watch", reason: `Watch because ${joinClauses(watches.map(clauseFor))}.` };
  }
  return {
    level: "clear",
    reason: "Clear. The stop, size, and market checks are inside policy.",
  };
}

function spotPrice(packet: EvidencePacket): number | null {
  const spot = findItem(packet, "price.usd") ?? findItem(packet, "token.price_usd");
  return spot && typeof spot.value === "number" ? spot.value : null;
}

export function explainRule(
  rule: RuleFinding,
  thesis: ThesisInput,
  packet: EvidencePacket,
  sizing: SizingResult,
): string {
  const riskUsd = thesis.equity * thesis.riskPct;
  const side = thesis.side === "long" ? "long" : "short";

  switch (rule.id) {
    case "invalidation_side": {
      const stopWord = thesis.side === "long" ? "below" : "above";
      const ok = thesis.side === "long" ? thesis.invalidation < thesis.entry : thesis.invalidation > thesis.entry;
      if (ok) {
        return `For a ${side}, the stop at ${formatUsd(thesis.invalidation)} sits ${stopWord} the entry at ${formatUsd(thesis.entry)}, so a loss is what closes the trade.`;
      }
      return `For a ${side}, the stop at ${formatUsd(thesis.invalidation)} is not ${stopWord} the entry at ${formatUsd(thesis.entry)}. Price would have to move in your favor to reach it.`;
    }
    case "risk_budget": {
      const warn = trimNumber(policyNumber(packet, "policy.risk_warn", 0.02) * 100);
      const block = trimNumber(policyNumber(packet, "policy.risk_block", 0.05) * 100);
      return `You would lose ${formatUsd(riskUsd)} if this stop hits. That is ${trimNumber(thesis.riskPercent)}% of a ${formatUsd(thesis.equity)} account. This desk warns above ${warn}% and blocks above ${block}%.`;
    }
    case "spot_vs_stop": {
      const spot = spotPrice(packet);
      if (spot == null) return rule.detail;
      const crossed = thesis.side === "long" ? spot <= thesis.invalidation : spot >= thesis.invalidation;
      if (crossed) {
        return `Spot is ${formatUsd(spot)}. The invalidation is ${formatUsd(thesis.invalidation)}, so price is already through the stop.`;
      }
      return `Spot is ${formatUsd(spot)}, still short of the invalidation at ${formatUsd(thesis.invalidation)}.`;
    }
    case "entry_vs_spot": {
      const divergence = numericItem(packet, "derived.entry_spot_divergence");
      const spot = spotPrice(packet);
      if (divergence == null || spot == null) {
        return "Spot price was not in the packet, so entry was not checked against the market.";
      }
      const limit = policyNumber(packet, "policy.entry_divergence", 0.03);
      const away = `${trimNumber(divergence * 100)}%`;
      const limitPct = `${trimNumber(limit * 100)}%`;
      if (divergence > limit) {
        return `Entry ${formatUsd(thesis.entry)} is ${away} away from the spot price ${formatUsd(spot)}. This desk watches anything beyond ${limitPct}.`;
      }
      return `Entry ${formatUsd(thesis.entry)} is within ${limitPct} of the spot price ${formatUsd(spot)}.`;
    }
    case "funding": {
      if (sizing.fundingDrag24hUsd == null) {
        return "No perpetual funding rate was available, so the carry cost is unknown.";
      }
      if (sizing.fundingDrag24hUsd < 0) {
        return "Funding is paying this side, so carry is not a cost on this trade.";
      }
      if (sizing.fundingDrag24hUsd === 0) {
        return "Funding is flat, so carry is not a cost on this trade.";
      }
      const exceeds = sizing.fundingDrag24hUsd > riskUsd;
      const cost = `This side pays about ${formatUsd(sizing.fundingDrag24hUsd)} in funding over 24 hours, against ${formatUsd(riskUsd)} you are willing to lose.`;
      return exceeds
        ? `${cost} A day of funding that exceeds that loss is a block.`
        : `${cost} That is a cost, and it is still inside the loss you allowed.`;
    }
    case "jupiter_impact": {
      if (!sizing.jupiter) {
        return "No Jupiter quote was attached, so the cost of getting into the position is unknown.";
      }
      const impact = sizing.jupiter.impactUsd;
      const limit = policyNumber(packet, "policy.impact_ratio", 0.01);
      if (impact > riskUsd) {
        return `Getting in on Jupiter costs about ${formatUsd(impact)}, which is more than the ${formatUsd(riskUsd)} this trade is allowed to lose.`;
      }
      if (sizing.jupiter.priceImpactRatio > limit) {
        return `Getting in on Jupiter costs about ${formatUsd(impact)}. Price impact is ${trimNumber(sizing.jupiter.priceImpactRatio * 100)}%, above the ${trimNumber(limit * 100)}% line this desk watches.`;
      }
      return `Getting in on Jupiter costs about ${formatUsd(impact)}, which fits inside the ${formatUsd(riskUsd)} you are willing to lose.`;
    }
    case "holders": {
      const share = numericItem(packet, "token.holders.top_10");
      const warn = trimNumber(policyNumber(packet, "policy.holder_top10_warn", 40));
      const block = trimNumber(policyNumber(packet, "policy.holder_top10_block", 70));
      if (share == null) return rule.detail;
      return `The top 10 wallets hold ${trimNumber(share)}% of supply. This desk watches above ${warn}% and blocks above ${block}%.`;
    }
    case "developer_holding": {
      const share = numericItem(packet, "token.developer_holding_pct");
      const warn = trimNumber(policyNumber(packet, "policy.developer_holding_warn", 10));
      if (share == null) return rule.detail;
      return `The developer wallet holds ${trimNumber(share)}%. This desk watches above ${warn}%.`;
    }
    case "honeypot": {
      if (rule.severity === "block") return "This token is flagged as a honeypot. A buy can be trapped.";
      if (rule.severity === "warn") return "The honeypot check did not come back as a clear no.";
      return "The honeypot check is clear.";
    }
    case "token.mint_authority":
      return rule.severity === "pass"
        ? "Mint authority is disabled."
        : "Mint authority is still set, so more tokens can be created.";
    case "token.freeze_authority":
      return rule.severity === "pass"
        ? "Freeze authority is disabled."
        : "Freeze authority is still set, so transfers can be frozen.";
    case "gt_score": {
      const score = numericItem(packet, "token.gt_score");
      const warn = trimNumber(policyNumber(packet, "policy.gt_score_warn", 50));
      if (score == null) return rule.detail;
      return `GeckoTerminal score is ${trimNumber(score)}. This desk watches below ${warn}.`;
    }
    case "target_side":
      return `The ${side} target at ${formatUsd(thesis.target ?? Number.NaN)} is not beyond the entry at ${formatUsd(thesis.entry)}, so the winning exit is not defined.`;
    case "reward_risk": {
      if (sizing.rewardRisk == null) return rule.detail;
      const block = trimNumber(policyNumber(packet, "policy.reward_risk_block", 1));
      const warn = trimNumber(policyNumber(packet, "policy.reward_risk_warn", 2));
      return `The target pays ${trimNumber(sizing.rewardRisk)} times the distance to the stop. This desk blocks below ${block} and watches below ${warn}.`;
    }
    case "pool_liquidity": {
      const reserve = numericItem(packet, "pool.0.reserve_usd");
      if (reserve == null || rule.title.includes("unavailable")) {
        return "Pool reserves were not available, so we could not check whether the pool can hold this size.";
      }
      const multiple = trimNumber(policyNumber(packet, "policy.pool_reserve_multiple", 10));
      return `The best pool holds ${formatUsd(reserve)}. This position is ${formatUsd(sizing.notional)}. This desk watches when the pool is under ${multiple} times that size, and blocks when the pool is smaller than the position.`;
    }
    case "insights_risk": {
      if (rule.title.includes("unavailable")) return "CoinGecko insights did not load, so that check is unknown.";
      if (rule.severity === "warn") return "A CoinGecko insight uses language about scams, exploits, or impersonation.";
      return "The latest CoinGecko insights do not mention scams, exploits, or impersonation.";
    }
    case "wallet_book": {
      const unrealized = numericItem(packet, "wallet.pnl.unrealized_pnl_usd");
      if (unrealized == null) return rule.detail;
      if (unrealized < 0 && Math.abs(unrealized) > riskUsd) {
        return `You are already down ${formatUsd(Math.abs(unrealized))} on this token, which is more than the ${formatUsd(riskUsd)} this new trade is allowed to lose.`;
      }
      if (unrealized < 0) {
        return `You are down ${formatUsd(Math.abs(unrealized))} on this token. That is inside the ${formatUsd(riskUsd)} this new trade is allowed to lose.`;
      }
      return `Unrealized PnL on this token is ${formatUsd(unrealized)}, so this book is not a loss against the new risk budget.`;
    }
    default:
      return rule.detail;
  }
}

export function walletBook(thesis: ThesisInput, packet: EvidencePacket): WalletBook {
  const realized = numericItem(packet, "wallet.pnl.realized_pnl_usd");
  const unrealized = numericItem(packet, "wallet.pnl.unrealized_pnl_usd");
  if (!thesis.wallet) {
    return {
      connected: false,
      realizedPnlUsd: null,
      unrealizedPnlUsd: null,
      note: "Market checks still ran. This token's PnL was not included.",
    };
  }
  if (realized == null && unrealized == null) {
    const unmatched = packet.gaps.some((gap) => gap.error.includes("no PnL row"));
    return {
      connected: true,
      realizedPnlUsd: null,
      unrealizedPnlUsd: null,
      note: unmatched
        ? "This wallet has no PnL row for this token."
        : "Wallet PnL for this token did not come back.",
    };
  }
  return {
    connected: true,
    realizedPnlUsd: realized,
    unrealizedPnlUsd: unrealized,
    note: "These figures are this token only, from the public wallet record at the time of the check.",
  };
}

export function buildDesk(
  thesis: ThesisInput,
  packet: EvidencePacket,
  sizing: SizingResult,
  rules: RuleFinding[],
): Desk {
  const verdict = aggregateVerdict(rules);
  const explained: ExplainedRule[] = rules.map((rule) => ({
    id: rule.id,
    severity: rule.severity,
    title: rule.title,
    detail: explainRule(rule, thesis, packet, sizing),
  }));
  return {
    level: verdict.level,
    reason: verdict.reason,
    positionSentence: positionSentence(thesis, sizing),
    rules: explained,
    wallet: walletBook(thesis, packet),
  };
}

export function evidenceGroupId(id: string): (typeof GROUP_ORDER)[number]["id"] {
  if (id.startsWith("wallet.")) return "wallet";
  if (id.startsWith("pool.") || id.startsWith("trade.")) return "pool";
  if (id.startsWith("sizing.") || id.startsWith("thesis.") || id.startsWith("policy.")) return "math";
  if (id.startsWith("price.") || id === "token.price_usd" || id === "derived.entry_spot_divergence") return "price";
  if (id.startsWith("deriv.")) return "funding";
  if (id.startsWith("token.") || id.startsWith("holder.") || id.startsWith("insight.") || id.startsWith("category.")) {
    return "safety";
  }
  return "other";
}

export function groupEvidence(packet: EvidencePacket): Array<{ id: string; label: string; items: EvidenceItem[] }> {
  const buckets = new Map<string, EvidenceItem[]>();
  for (const item of packet.items) {
    const id = evidenceGroupId(item.id);
    const list = buckets.get(id);
    if (list) list.push(item);
    else buckets.set(id, [item]);
  }
  return GROUP_ORDER.flatMap((group) => {
    const items = buckets.get(group.id);
    return items && items.length ? [{ id: group.id, label: group.label, items }] : [];
  });
}
