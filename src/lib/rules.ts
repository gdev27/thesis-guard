import { findItem, numericItem, quoted } from "./evidence";
import type { EvidencePacket, RuleFinding, SizingResult, ThesisInput } from "./types";

function gap(packet: EvidencePacket, fragment: string): boolean {
  return packet.gaps.some((row) => row.source.includes(fragment));
}

function finding(
  id: string,
  severity: RuleFinding["severity"],
  title: string,
  detail: string,
  citations: string[],
): RuleFinding {
  return { id, severity, title, detail, citations };
}

export function evaluateRules(
  thesis: ThesisInput,
  packet: EvidencePacket,
  sizing: SizingResult,
): RuleFinding[] {
  const rules: RuleFinding[] = [];
  const entry = quoted(findItem(packet, "thesis.entry"));
  const invalidation = quoted(findItem(packet, "thesis.invalidation"));
  const longStop = thesis.invalidation < thesis.entry;
  const shortStop = thesis.invalidation > thesis.entry;
  const stopOk = thesis.side === "long" ? longStop : shortStop;
  rules.push(
    finding(
      "invalidation_side",
      stopOk ? "pass" : "block",
      stopOk ? "Invalidation sits on the losing side" : "Invalidation is on the wrong side",
      stopOk
        ? `${thesis.side} invalidation ${invalidation} is beyond entry ${entry}.`
        : `${thesis.side} invalidation ${invalidation} does not sit beyond entry ${entry}.`,
      ["thesis.entry", "thesis.invalidation"],
    ),
  );

  const riskPct = quoted(findItem(packet, "thesis.risk_pct"));
  const riskUsd = quoted(findItem(packet, "thesis.risk_usd"));
  const warnLine = quoted(findItem(packet, "policy.risk_warn"));
  const blockLine = quoted(findItem(packet, "policy.risk_block"));
  const riskSeverity =
    thesis.riskPct > (numericItem(packet, "policy.risk_block") ?? 0.05)
      ? "block"
      : thesis.riskPct > (numericItem(packet, "policy.risk_warn") ?? 0.02)
        ? "warn"
        : "pass";
  rules.push(
    finding(
      "risk_budget",
      riskSeverity,
      riskSeverity === "pass" ? "Risk budget is inside policy" : "Risk budget exceeds policy",
      `riskPct ${riskPct} puts ${riskUsd} of equity at risk. Warn above ${warnLine}. Block above ${blockLine}.`,
      ["thesis.risk_pct", "thesis.risk_usd", "policy.risk_warn", "policy.risk_block"],
    ),
  );

  const spot = findItem(packet, "price.usd") ?? findItem(packet, "token.price_usd");
  const divergence = findItem(packet, "derived.entry_spot_divergence");
  if (spot && divergence && typeof divergence.value === "number") {
    const limit = numericItem(packet, "policy.entry_divergence") ?? 0.03;
    rules.push(
      finding(
        "entry_vs_spot",
        divergence.value > limit ? "warn" : "pass",
        divergence.value > limit ? "Entry is away from spot" : "Entry is near spot",
        `Divergence ${quoted(divergence)} against limit ${quoted(findItem(packet, "policy.entry_divergence"))}. Entry ${entry}. Spot ${quoted(spot)}.`,
        ["derived.entry_spot_divergence", "policy.entry_divergence", "thesis.entry", spot.id],
      ),
    );
  } else {
    rules.push(
      finding(
        "entry_vs_spot",
        "warn",
        "Spot price missing",
        gap(packet, "/simple/price")
          ? "The simple price request failed, so entry was not checked against spot."
          : "No spot price is in the evidence packet.",
        [],
      ),
    );
  }

  if (spot && typeof spot.value === "number") {
    const crossed = thesis.side === "long" ? spot.value <= thesis.invalidation : spot.value >= thesis.invalidation;
    rules.push(
      finding(
        "spot_vs_stop",
        crossed ? "block" : "pass",
        crossed ? "Spot has crossed the invalidation" : "Spot is still on the safe side of invalidation",
        `Spot ${quoted(spot)}. Invalidation ${invalidation}.`,
        [spot.id, "thesis.invalidation"],
      ),
    );
  }

  const funding = findItem(packet, "deriv.primary.funding_rate");
  const drag = findItem(packet, "sizing.funding_drag_24h");
  if (funding && drag && sizing.fundingDrag24hUsd != null && riskUsd) {
    const dragValue = sizing.fundingDrag24hUsd;
    const severity =
      dragValue > thesis.equity * thesis.riskPct ? "block" : dragValue > 0 ? "warn" : "pass";
    rules.push(
      finding(
        "funding",
        severity,
        severity === "pass" ? "Funding is not a cost to this side" : "Funding drag hits this side",
        `Funding rate ${quoted(funding)} implies 24h drag ${quoted(drag)} against risk usd ${riskUsd}.`,
        ["deriv.primary.funding_rate", "sizing.funding_drag_24h", "thesis.risk_usd"],
      ),
    );
  } else {
    rules.push(
      finding(
        "funding",
        "warn",
        "Funding rate unavailable",
        gap(packet, "/derivatives")
          ? "The derivatives request failed, so funding drag was not applied."
          : "No perpetual funding rate is in the packet, so carry cost is unknown.",
        [],
      ),
    );
  }

  const impact = findItem(packet, "sizing.jupiter_impact_usd");
  const ratio = findItem(packet, "sizing.jupiter_impact_ratio");
  if (impact && ratio && sizing.jupiter) {
    const ratioLimit = numericItem(packet, "policy.impact_ratio") ?? 0.01;
    const severity =
      sizing.jupiter.impactUsd > thesis.equity * thesis.riskPct
        ? "block"
        : sizing.jupiter.priceImpactRatio > ratioLimit
          ? "warn"
          : "pass";
    rules.push(
      finding(
        "jupiter_impact",
        severity,
        severity === "pass" ? "Jupiter impact fits the risk budget" : "Jupiter impact is material",
        `Impact usd ${quoted(impact)} from ratio ${quoted(ratio)}. Warn above ratio ${quoted(findItem(packet, "policy.impact_ratio"))}. Risk usd ${riskUsd}.`,
        ["sizing.jupiter_impact_usd", "sizing.jupiter_impact_ratio", "policy.impact_ratio", "thesis.risk_usd"],
      ),
    );
  } else {
    rules.push(
      finding(
        "jupiter_impact",
        "warn",
        "Jupiter impact unavailable",
        "No Jupiter quote was attached, so slippage into the position is unknown.",
        [],
      ),
    );
  }

  const top10 = findItem(packet, "token.holders.top_10");
  if (top10 && typeof top10.value === "number") {
    const blockAt = numericItem(packet, "policy.holder_top10_block") ?? 70;
    const warnAt = numericItem(packet, "policy.holder_top10_warn") ?? 40;
    const severity = top10.value > blockAt ? "block" : top10.value > warnAt ? "warn" : "pass";
    rules.push(
      finding(
        "holders",
        severity,
        severity === "pass" ? "Top holder share is inside policy" : "Top holders are concentrated",
        `Top holder share ${quoted(top10)}. Warn above ${quoted(findItem(packet, "policy.holder_top10_warn"))}. Block above ${quoted(findItem(packet, "policy.holder_top10_block"))}.`,
        ["token.holders.top_10", "policy.holder_top10_warn", "policy.holder_top10_block"],
      ),
    );
  }

  const dev = findItem(packet, "token.developer_holding_pct");
  if (dev && typeof dev.value === "number") {
    const warnAt = numericItem(packet, "policy.developer_holding_warn") ?? 10;
    rules.push(
      finding(
        "developer_holding",
        dev.value > warnAt ? "warn" : "pass",
        dev.value > warnAt ? "Developer still holds a large share" : "Developer holding is inside policy",
        `Developer holding ${quoted(dev)}. Warn above ${quoted(findItem(packet, "policy.developer_holding_warn"))}.`,
        ["token.developer_holding_pct", "policy.developer_holding_warn"],
      ),
    );
  }

  const honeypot = findItem(packet, "token.is_honeypot");
  if (honeypot) {
    const flag = String(honeypot.value).toLowerCase();
    const severity = flag === "true" || flag === "yes" ? "block" : flag === "unknown" ? "warn" : "pass";
    rules.push(
      finding(
        "honeypot",
        severity,
        severity === "block" ? "Token is flagged as a honeypot" : "Honeypot flag",
        `is_honeypot ${flag}.`,
        ["token.is_honeypot"],
      ),
    );
  }

  for (const id of ["token.mint_authority", "token.freeze_authority"] as const) {
    const item = findItem(packet, id);
    if (!item) continue;
    const flag = String(item.value).toLowerCase();
    const open = flag !== "no" && flag !== "none" && flag !== "null";
    rules.push(
      finding(
        id,
        open ? "warn" : "pass",
        open ? `${item.label} is still set` : `${item.label} is disabled`,
        `${item.label} value ${flag}.`,
        [id],
      ),
    );
  }

  const score = findItem(packet, "token.gt_score");
  if (score && typeof score.value === "number") {
    const warnAt = numericItem(packet, "policy.gt_score_warn") ?? 50;
    rules.push(
      finding(
        "gt_score",
        score.value < warnAt ? "warn" : "pass",
        score.value < warnAt ? "GeckoTerminal score is low" : "GeckoTerminal score clears the line",
        `gt score ${quoted(score)}. Warn below ${quoted(findItem(packet, "policy.gt_score_warn"))}.`,
        ["token.gt_score", "policy.gt_score_warn"],
      ),
    );
  }

  if (thesis.target != null) {
    const target = quoted(findItem(packet, "thesis.target"));
    const beyond = thesis.side === "long" ? thesis.target > thesis.entry : thesis.target < thesis.entry;
    if (!beyond) {
      rules.push(
        finding(
          "target_side",
          "block",
          "Target is not beyond entry",
          `${thesis.side} target ${target} is not beyond entry ${entry}.`,
          ["thesis.target", "thesis.entry"],
        ),
      );
    } else if (sizing.rewardRisk != null) {
      const rr = quoted(findItem(packet, "sizing.reward_risk"));
      const blockAt = numericItem(packet, "policy.reward_risk_block") ?? 1;
      const warnAt = numericItem(packet, "policy.reward_risk_warn") ?? 2;
      const severity = sizing.rewardRisk < blockAt ? "block" : sizing.rewardRisk < warnAt ? "warn" : "pass";
      rules.push(
        finding(
          "reward_risk",
          severity,
          severity === "pass" ? "Target pays for the stop" : "Target is tight versus the stop",
          `Reward to risk ${rr}. Block below ${quoted(findItem(packet, "policy.reward_risk_block"))}. Warn below ${quoted(findItem(packet, "policy.reward_risk_warn"))}.`,
          ["sizing.reward_risk", "policy.reward_risk_block", "policy.reward_risk_warn"],
        ),
      );
    }
  }

  const reserve = findItem(packet, "pool.0.reserve_usd");
  const notional = quoted(findItem(packet, "sizing.notional"));
  const multiple = quoted(findItem(packet, "policy.pool_reserve_multiple"));
  if (reserve && typeof reserve.value === "number" && notional) {
    const multipleN = numericItem(packet, "policy.pool_reserve_multiple") ?? 10;
    const severity =
      reserve.value < sizing.notional ? "block" : reserve.value < sizing.notional * multipleN ? "warn" : "pass";
    rules.push(
      finding(
        "pool_liquidity",
        severity,
        severity === "pass" ? "Best pool can hold the notional" : "Best pool is thin versus notional",
        `Pool reserve ${quoted(reserve)} versus notional ${notional}. Warn below ${multiple} times notional.`,
        ["pool.0.reserve_usd", "sizing.notional", "policy.pool_reserve_multiple"],
      ),
    );
  } else if (gap(packet, "/pools")) {
    rules.push(
      finding("pool_liquidity", "warn", "Pool reserves unavailable", "The pools request failed.", []),
    );
  }

  const flagged = packet.items.filter((item) => {
    if (!item.id.startsWith("insight.")) return false;
    return /scam|impersonat|exploit|hack|rug|honeypot/i.test(item.text);
  });
  if (flagged.length) {
    rules.push(
      finding(
        "insights_risk",
        "warn",
        "CoinGecko insight language is hostile",
        flagged
          .slice(0, 3)
          .map((item) => item.label)
          .join(" · "),
        flagged.map((item) => item.id),
      ),
    );
  } else if (gap(packet, "/insights")) {
    rules.push(
      finding("insights_risk", "warn", "Insights unavailable", "The insights request failed.", []),
    );
  } else if (packet.items.some((item) => item.id.startsWith("insight."))) {
    rules.push(
      finding(
        "insights_risk",
        "pass",
        "Latest insights do not flag theft or impersonation",
        "No scam, exploit, hack, rug, or impersonation language in the sampled insights.",
        packet.items.filter((item) => item.id.startsWith("insight.")).map((item) => item.id),
      ),
    );
  }

  const unrealized = findItem(packet, "wallet.pnl.unrealized_pnl_usd");
  if (unrealized && typeof unrealized.value === "number") {
    const riskUsdN = thesis.equity * thesis.riskPct;
    const loss = unrealized.value < 0 ? Math.abs(unrealized.value) : 0;
    const severity = loss > riskUsdN ? "warn" : "pass";
    rules.push(
      finding(
        "wallet_book",
        severity,
        severity === "warn"
          ? "Unrealized loss exceeds this trade's risk"
          : "Unrealized PnL is inside this trade's risk",
        `unrealized ${quoted(unrealized)} versus risk usd ${quoted(findItem(packet, "thesis.risk_usd"))}.`,
        ["wallet.pnl.unrealized_pnl_usd", "thesis.risk_usd"],
      ),
    );
  }

  return rules;
}
