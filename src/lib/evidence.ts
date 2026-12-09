import {
  derivatives,
  insights,
  poolTrades,
  simplePrice,
  tokenInfo,
  tokenPools,
  topHolders,
  walletPnl,
  walletTrades,
} from "./coingecko";
import type { EvidenceItem } from "./citation";
import { crossSectionalPercentile } from "./stats";

const SOL_MINT = "So11111111111111111111111111111111111111112";

export type ThesisInput = {
  asset: string; // solana | mint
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
};

function push(list: EvidenceItem[], id: string, value: unknown, label?: string) {
  list.push({ id, value, label });
}

export async function buildEvidencePacket(input: ThesisInput) {
  const evidence: EvidenceItem[] = [];
  const coinId = input.coinId ?? (input.asset.toLowerCase() === "sol" || input.asset === "solana" ? "solana" : undefined);
  const mint =
    input.mint ??
    (coinId === "solana" ? SOL_MINT : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.asset) ? input.asset : undefined);

  push(evidence, "thesis.direction", input.direction);
  push(evidence, "thesis.entry", input.entry);
  push(evidence, "thesis.invalidation", input.invalidation);
  if (input.target != null) push(evidence, "thesis.target", input.target);
  push(evidence, "thesis.equity", input.equity);
  push(evidence, "thesis.riskPct", input.riskPct);

  if (coinId) {
    try {
      const px = await simplePrice([coinId]);
      push(evidence, "spot.usd", px[coinId]?.usd ?? null, "CoinGecko spot USD");
      push(evidence, "spot.change24h", px[coinId]?.usd_24h_change ?? null, "CoinGecko 24h %");
    } catch (e) {
      push(evidence, "spot.error", e instanceof Error ? e.message : "unavailable");
    }

    try {
      const derivs = await derivatives(coinId);
      const ois = derivs.map((d) => d.open_interest);
      const fundings = derivs.map((d) => d.funding_rate);
      const top = [...derivs].sort((a, b) => b.open_interest - a.open_interest)[0];
      if (top) {
        push(evidence, "funding.latest_raw", top.funding_rate, `${top.market} raw funding`);
        push(evidence, "oi.top", top.open_interest, `${top.market} OI`);
        push(
          evidence,
          "oi.percentile",
          crossSectionalPercentile(top.open_interest, ois),
          "Cross-sectional OI percentile among CG perp tickers",
        );
      }
      push(evidence, "funding.sampleSize", fundings.length);
      push(evidence, "oi.exchangeCount", ois.length);
    } catch (e) {
      push(evidence, "derivatives.error", e instanceof Error ? e.message : "unavailable");
    }

    try {
      const ins = await insights(coinId);
      ins.slice(0, 3).forEach((row, i) => {
        push(evidence, `insight.${i}.title`, row.title);
        push(evidence, `insight.${i}.description`, row.description);
        push(evidence, `insight.${i}.posted_at`, row.posted_at);
      });
    } catch (e) {
      push(evidence, "insights.error", e instanceof Error ? e.message : "unavailable");
    }
  }

  if (mint) {
    try {
      const info = await tokenInfo(mint);
      const attrs = info.data?.attributes ?? {};
      push(evidence, "token.gt_score", attrs.gt_score ?? null);
      push(evidence, "token.mint_authority", attrs.mint_authority ?? null);
      push(evidence, "token.freeze_authority", attrs.freeze_authority ?? null);
      push(evidence, "token.is_honeypot", attrs.is_honeypot ?? null);
      push(evidence, "token.top10_holder_pct", (attrs.holders as { distribution_percentage?: { top_10?: string } } | undefined)?.distribution_percentage?.top_10 ?? null);
    } catch (e) {
      push(evidence, "token.info.error", e instanceof Error ? e.message : "unavailable");
    }

    try {
      const holders = await topHolders(mint);
      const list = holders.data?.attributes?.holders ?? [];
      push(evidence, "holders.count_returned", list.length);
      if (list[0]) push(evidence, "holders.top1_pct", list[0].percentage ?? list[0].share ?? null);
    } catch (e) {
      push(evidence, "holders.error", e instanceof Error ? e.message : "unavailable");
    }

    try {
      const pools = await tokenPools(mint);
      const top = pools.data?.[0];
      const attrs = top?.attributes ?? {};
      push(evidence, "pool.liquidity_usd", attrs.reserve_in_usd ? Number(attrs.reserve_in_usd) : null);
      push(evidence, "pool.name", attrs.name ?? null);
      const poolAddr =
        typeof attrs.address === "string"
          ? attrs.address
          : typeof top?.id === "string"
            ? top.id.split("_").pop()
            : null;
      if (poolAddr) {
        try {
          const trades = await poolTrades(poolAddr);
          let buy = 0;
          let sell = 0;
          for (const t of trades.data ?? []) {
            const side = String(t.attributes?.kind ?? t.attributes?.type ?? "").toLowerCase();
            const vol = Number(t.attributes?.volume_in_usd ?? t.attributes?.amount_usd ?? 0);
            if (side.includes("buy")) buy += vol;
            else if (side.includes("sell")) sell += vol;
          }
          push(evidence, "trades.buy_usd", buy);
          push(evidence, "trades.sell_usd", sell);
          push(evidence, "trades.imbalance", buy - sell);
        } catch (e) {
          push(evidence, "trades.error", e instanceof Error ? e.message : "unavailable");
        }
      }
    } catch (e) {
      push(evidence, "pool.error", e instanceof Error ? e.message : "unavailable");
    }
  }

  if (input.wallet) {
    try {
      push(evidence, "wallet.pnl", await walletPnl(input.wallet));
    } catch (e) {
      push(evidence, "wallet.pnl.error", e instanceof Error ? e.message : "unavailable");
    }
    try {
      push(evidence, "wallet.trades", await walletTrades(input.wallet));
    } catch (e) {
      push(evidence, "wallet.trades.error", e instanceof Error ? e.message : "unavailable");
    }
  }

  return evidence;
}

export function ruleBasedCounterpoints(evidence: EvidenceItem[]): string[] {
  const get = (id: string) => evidence.find((e) => e.id === id)?.value;
  const lines: string[] = [];
  const oiPct = Number(get("oi.percentile"));
  if (Number.isFinite(oiPct) && oiPct >= 80) {
    lines.push(
      `Crowding risk: top venue OI sits at the ${oiPct.toFixed(0)}th cross-sectional percentile among CoinGecko perpetual tickers (oi.percentile).`,
    );
  }
  const top10 = get("token.top10_holder_pct");
  if (top10 != null && Number(top10) >= 40) {
    lines.push(`Holder concentration: top-10 share is ${top10}% (token.top10_holder_pct).`);
  }
  if (get("token.mint_authority") && get("token.mint_authority") !== "null") {
    lines.push(`Security flag: mint authority is set (token.mint_authority).`);
  }
  if (get("token.freeze_authority") && get("token.freeze_authority") !== "null") {
    lines.push(`Security flag: freeze authority is set (token.freeze_authority).`);
  }
  if (get("token.is_honeypot") === true || get("token.is_honeypot") === "true") {
    lines.push(`Security flag: honeypot indicator true (token.is_honeypot).`);
  }
  const liq = Number(get("pool.liquidity_usd"));
  if (Number.isFinite(liq) && liq < 50_000) {
    lines.push(`Liquidity risk: top pool reserve_in_usd is ${liq} (pool.liquidity_usd).`);
  }
  const imbalance = Number(get("trades.imbalance"));
  const direction = get("thesis.direction");
  if (Number.isFinite(imbalance)) {
    if (direction === "long" && imbalance < 0) {
      lines.push(`Flow headwind: recent pool sell USD exceeds buy USD by ${Math.abs(imbalance)} (trades.imbalance).`);
    }
    if (direction === "short" && imbalance > 0) {
      lines.push(`Flow headwind: recent pool buy USD exceeds sell USD by ${imbalance} (trades.imbalance).`);
    }
  }
  if (!lines.length) {
    lines.push("No automatic red flags fired from the evidence packet; review insight.* rows manually.");
  }
  return lines;
}
