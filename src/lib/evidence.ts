import { isSolAsset, resolveAssetInput, WSOL_MINT } from "./asset";
import { crossSectionalPercentile } from "./stats";
import { cgFetch, coingeckoConfigured } from "./coingecko";
import { formatNum } from "./numbers";
import type { EvidenceGap, EvidenceItem, EvidencePacket, ResolvedAsset, ThesisInput } from "./types";

export type RawSources = {
  simplePrice?: unknown;
  derivatives?: unknown;
  insights?: unknown;
  tokenData?: unknown;
  tokenInfo?: unknown;
  topHolders?: unknown;
  pools?: unknown;
  trades?: unknown;
  coin?: unknown;
  walletPnl?: unknown;
  walletTrades?: unknown;
};

const COIN_QUERY = {
  localization: "false",
  tickers: "false",
  market_data: "false",
  community_data: "false",
  developer_data: "false",
  sparkline: "false",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function attributesOf(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null;
  const data = payload.data;
  if (isRecord(data) && isRecord(data.attributes)) return data.attributes;
  return null;
}

function rowsOf(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  const data = payload.data;
  if (Array.isArray(data)) {
    return data.map((row) => {
      if (!isRecord(row)) return null;
      return isRecord(row.attributes) ? row.attributes : row;
    }).filter((row): row is Record<string, unknown> => row !== null);
  }
  const attrs = attributesOf(payload);
  if (!attrs) return [];
  if (Array.isArray(attrs.holders)) return attrs.holders.filter(isRecord);
  return [attrs];
}

function num(value: unknown): { n: number; raw: string } | null {
  if (typeof value === "number" && Number.isFinite(value)) return { n: value, raw: String(value) };
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value.trim()))) {
    return { n: Number(value.trim()), raw: value.trim() };
  }
  return null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function evidenceItem(input: {
  id: string;
  source: string;
  label: string;
  raw?: string;
  value?: number | string | boolean | null;
  extra?: string;
}): EvidenceItem {
  const raw = input.raw;
  const value = raw !== undefined ? (num(raw)?.n ?? raw) : (input.value ?? null);
  const valueText = raw !== undefined ? raw : input.value === undefined || input.value === null ? "" : String(input.value);
  const parts = [input.label];
  if (valueText !== "") parts.push(`value=${valueText}`);
  if (input.extra) parts.push(input.extra);
  return { id: input.id, source: input.source, label: input.label, value, text: parts.join("; ") };
}

function pushNum(
  items: EvidenceItem[],
  id: string,
  source: string,
  label: string,
  value: unknown,
  extra?: string,
) {
  const parsed = num(value);
  if (!parsed) return;
  items.push(evidenceItem({ id, source, label, raw: parsed.raw, extra }));
}

export function quoted(item: EvidenceItem | undefined): string | null {
  if (!item) return null;
  const match = item.text.match(/(?:^|; )value=([^;]+)/);
  return match ? match[1].trim() : null;
}

export function findItem(packet: EvidencePacket, id: string): EvidenceItem | undefined {
  return packet.items.find((item) => item.id === id);
}

export function numericItem(packet: EvidencePacket, id: string): number | null {
  const item = findItem(packet, id);
  if (!item) return null;
  return typeof item.value === "number" ? item.value : num(item.value)?.n ?? null;
}

function readCoinId(payload: unknown): string | null {
  const attrs = attributesOf(payload);
  return str(attrs?.coingecko_coin_id);
}

function readSymbol(payload: unknown): string | null {
  return str(attributesOf(payload)?.symbol);
}

function hasCategories(info: unknown): boolean {
  const categories = attributesOf(info)?.categories;
  return Array.isArray(categories) && categories.some((name) => typeof name === "string" && name.trim() !== "");
}

function readDecimals(info: unknown, data: unknown, mint: string): number | null {
  const fromInfo = attributesOf(info)?.decimals;
  const fromData = attributesOf(data)?.decimals;
  const parsed = num(fromInfo) ?? num(fromData);
  if (parsed && parsed.n >= 0 && parsed.n <= 18) return parsed.n;
  if (mint === WSOL_MINT) return 9;
  return null;
}

function addPrice(items: EvidenceItem[], payload: unknown, coinId: string | null) {
  if (!isRecord(payload) || !coinId || !isRecord(payload[coinId])) return;
  const row = payload[coinId];
  pushNum(items, "price.usd", "/simple/price", "usd price", row.usd);
  pushNum(items, "price.usd_24h_change", "/simple/price", "usd change", row.usd_24h_change);
  pushNum(items, "price.usd_24h_vol", "/simple/price", "usd volume", row.usd_24h_vol);
  pushNum(items, "price.usd_market_cap", "/simple/price", "usd market cap", row.usd_market_cap);
}

function addDerivatives(items: EvidenceItem[], payload: unknown, coinId: string | null) {
  const rows = (Array.isArray(payload) ? payload : []).filter(isRecord);
  const perps = rows
    .filter((row) => {
      const type = str(row.contract_type) ?? "perpetual";
      const id = str(row.coin_id);
      return type === "perpetual" && (coinId == null || id == null || id === coinId);
    })
    .sort((a, b) => (num(b.open_interest)?.n ?? 0) - (num(a.open_interest)?.n ?? 0))
    .slice(0, 3);
  perps.forEach((row, index) => {
    const prefix = index === 0 ? "deriv.primary" : `deriv.${index}`;
    const market = str(row.market) ?? str(row.symbol) ?? "perpetual";
    const extra = [`market=${market}`, str(row.symbol) ? `symbol=${row.symbol}` : ""]
      .filter(Boolean)
      .join("; ");
    pushNum(items, `${prefix}.funding_rate`, "/derivatives", `${market} funding rate`, row.funding_rate, extra);
    pushNum(items, `${prefix}.open_interest`, "/derivatives", `${market} open interest`, row.open_interest, extra);
    pushNum(items, `${prefix}.price`, "/derivatives", `${market} price`, row.price, extra);
    pushNum(items, `${prefix}.index`, "/derivatives", `${market} index`, row.index, extra);
    pushNum(items, `${prefix}.volume_24h`, "/derivatives", `${market} volume`, row.volume_24h, extra);
    pushNum(items, `${prefix}.basis`, "/derivatives", `${market} basis`, row.basis, extra);
  });
  const openInterest = perps
    .map((row) => num(row.open_interest)?.n)
    .filter((value): value is number => value != null);
  const primaryOi = num(perps[0]?.open_interest)?.n;
  if (primaryOi != null && openInterest.length >= 2) {
    const percentile = crossSectionalPercentile(primaryOi, openInterest);
    if (percentile != null) {
      items.push(
        evidenceItem({
          id: "deriv.primary.oi_percentile",
          source: "/derivatives",
          label: "open interest percentile",
          raw: formatNum(percentile),
        }),
      );
    }
  }
}

function addInsights(items: EvidenceItem[], payload: unknown) {
  const rows = (Array.isArray(payload) ? payload : []).filter(isRecord).slice(0, 5);
  rows.forEach((row, index) => {
    const title = str(row.title) ?? "Untitled insight";
    const description = (str(row.description) ?? "").slice(0, 500);
    const posted = str(row.posted_at) ?? "";
    items.push(
      evidenceItem({
        id: `insight.${index}`,
        source: "/insights",
        label: title,
        value: title,
        extra: [description ? `description=${description}` : "", posted ? `posted_at=${posted}` : ""]
          .filter(Boolean)
          .join("; "),
      }),
    );
  });
}

function addToken(items: EvidenceItem[], data: unknown, info: unknown) {
  const dataAttrs = attributesOf(data);
  const infoAttrs = attributesOf(info);
  if (dataAttrs) {
    pushNum(items, "token.price_usd", "/onchain/networks/solana/tokens/{address}", "token price usd", dataAttrs.price_usd);
    pushNum(items, "token.market_cap_usd", "/onchain/networks/solana/tokens/{address}", "token market cap", dataAttrs.market_cap_usd ?? dataAttrs.market_cap);
    pushNum(items, "token.fdv_usd", "/onchain/networks/solana/tokens/{address}", "token fdv", dataAttrs.fdv_usd);
    pushNum(items, "token.reserve_usd", "/onchain/networks/solana/tokens/{address}", "token reserve usd", dataAttrs.total_reserve_in_usd);
    const volume = isRecord(dataAttrs.volume_usd) ? dataAttrs.volume_usd.h24 : dataAttrs.volume_usd_h24;
    pushNum(items, "token.volume_h24", "/onchain/networks/solana/tokens/{address}", "token volume", volume);
  }
  if (!infoAttrs) return;
  const source = "/onchain/networks/solana/tokens/{address}/info";
  pushNum(items, "token.gt_score", source, "gt score", infoAttrs.gt_score);
  pushNum(items, "token.decimals", source, "token decimals", infoAttrs.decimals);
  const holders = isRecord(infoAttrs.holders) ? infoAttrs.holders : null;
  if (holders) {
    pushNum(items, "token.holders.count", source, "holder count", holders.count);
    const dist = isRecord(holders.distribution_percentage) ? holders.distribution_percentage : null;
    if (dist) pushNum(items, "token.holders.top_10", source, "top holders share", dist.top_10);
  }
  pushNum(items, "token.developer_holding_pct", source, "developer holding share", infoAttrs.developer_holding_percentage);
  const honeypot = infoAttrs.is_honeypot;
  if (typeof honeypot === "boolean" || typeof honeypot === "string") {
    items.push(evidenceItem({ id: "token.is_honeypot", source, label: "honeypot flag", value: String(honeypot) }));
  }
  const mintAuthority = infoAttrs.mint_authority;
  if (mintAuthority === null || typeof mintAuthority === "string") {
    items.push(
      evidenceItem({
        id: "token.mint_authority",
        source,
        label: "mint authority",
        value: mintAuthority ?? "none",
      }),
    );
  }
  const freeze = infoAttrs.freeze_authority;
  if (freeze === null || typeof freeze === "string") {
    items.push(
      evidenceItem({
        id: "token.freeze_authority",
        source,
        label: "freeze authority",
        value: freeze ?? "none",
      }),
    );
  }
  const categories = Array.isArray(infoAttrs.categories)
    ? infoAttrs.categories.filter((name): name is string => typeof name === "string" && name.trim() !== "")
    : [];
  categories.slice(0, 8).forEach((name, index) => {
    items.push(evidenceItem({ id: `category.${index}`, source, label: "category", value: name }));
  });
}

function addHolders(items: EvidenceItem[], payload: unknown) {
  const holders = rowsOf(payload).slice(0, 5);
  holders.forEach((row, index) => {
    const source = "/onchain/networks/solana/tokens/{address}/top_holders";
    const label = str(row.label) ?? "holder";
    pushNum(items, `holder.${index}.percentage`, source, `${label} share`, row.percentage ?? row.percent);
    pushNum(items, `holder.${index}.value_usd`, source, `${label} value`, row.value_usd ?? row.value ?? row.usd_value);
  });
}

function addPools(items: EvidenceItem[], payload: unknown) {
  rowsOf(payload)
    .slice(0, 3)
    .forEach((row, index) => {
      const source = "/onchain/networks/solana/tokens/{address}/pools";
      const name = str(row.name) ?? "pool";
      const volume = isRecord(row.volume_usd) ? row.volume_usd.h24 : row.volume_usd_h24;
      const change = isRecord(row.price_change_percentage) ? row.price_change_percentage.h24 : null;
      pushNum(items, `pool.${index}.reserve_usd`, source, `${name} reserve`, row.reserve_in_usd ?? row.reserve_usd, `name=${name}`);
      pushNum(items, `pool.${index}.volume_h24`, source, `${name} volume`, volume, `name=${name}`);
      pushNum(items, `pool.${index}.price_change`, source, `${name} price change`, change, `name=${name}`);
    });
}

function addTrades(items: EvidenceItem[], payload: unknown) {
  const trades = rowsOf(payload).slice(0, 5);
  if (trades.length) {
    items.push(
      evidenceItem({
        id: "trade.count",
        source: "/onchain/networks/solana/tokens/{address}/trades",
        label: "recent trades sampled",
        raw: String(trades.length),
      }),
    );
  }
  trades.forEach((row, index) => {
    const source = "/onchain/networks/solana/tokens/{address}/trades";
    const kind = str(row.kind) ?? str(row.type) ?? "";
    pushNum(items, `trade.${index}.volume_usd`, source, "trade volume", row.volume_in_usd ?? row.volume_usd, kind ? `kind=${kind}` : undefined);
    pushNum(items, `trade.${index}.price_usd`, source, "trade price", row.price_to_in_usd ?? row.price_usd ?? row.price_from_in_usd);
  });
}

const PNL_KEYS = [
  "realized_pnl_usd",
  "unrealized_pnl_usd",
  "total_pnl_usd",
  "total_buy_usd",
  "total_sell_usd",
  "realized_pnl_percentage",
  "unrealized_pnl_percentage",
] as const;

function pnlTokenAddress(row: Record<string, unknown>): string | null {
  return str(row.token_address) ?? str(row.token_mint) ?? str(row.mint) ?? str(row.address);
}

function tradeTokenAddress(row: Record<string, unknown>): string | null {
  return str(row.token_address) ?? str(row.token_mint) ?? str(row.mint);
}

function readPnl(row: Record<string, unknown>, key: string): { n: number; raw: string } | null {
  const direct = num(row[key]);
  if (direct) return direct;
  for (const value of Object.values(row)) {
    if (!isRecord(value)) continue;
    const nested = num(value[key]);
    if (nested) return nested;
  }
  return null;
}

function rowHasPnl(row: Record<string, unknown>): boolean {
  return PNL_KEYS.some((key) => readPnl(row, key));
}

function collectPnlRows(node: unknown, out: Record<string, unknown>[], seen: WeakSet<object>, depth: number) {
  if (depth > 8 || node == null || typeof node !== "object") return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const entry of node) collectPnlRows(entry, out, seen, depth + 1);
    return;
  }
  if (!isRecord(node)) return;
  if (pnlTokenAddress(node) && rowHasPnl(node)) out.push(node);
  for (const value of Object.values(node)) collectPnlRows(value, out, seen, depth + 1);
}

function addWallet(items: EvidenceItem[], gaps: EvidenceGap[], pnl: unknown, trades: unknown, mint: string) {
  if (pnl != null) {
    const rows: Record<string, unknown>[] = [];
    collectPnlRows(pnl, rows, new WeakSet(), 0);
    const matched = rows.filter((row) => pnlTokenAddress(row) === mint);
    if (matched.length === 0) {
      gaps.push({ source: "wallet.pnl", error: "no PnL row for this mint" });
    } else {
      const seen = new Set<string>();
      for (const row of matched) {
        for (const key of PNL_KEYS) {
          if (seen.has(key)) continue;
          const parsed = readPnl(row, key);
          if (!parsed) continue;
          seen.add(key);
          items.push(
            evidenceItem({
              id: `wallet.pnl.${key}`,
              source: "/onchain/wallets/{address}/pnl",
              label: `wallet ${key.replace(/_/g, " ")}`,
              raw: parsed.raw,
            }),
          );
        }
      }
    }
  }
  const tradeRows = rowsOf(trades)
    .filter((row) => {
      const address = tradeTokenAddress(row);
      return address == null || address === mint;
    })
    .slice(0, 5);
  tradeRows.forEach((row, index) => {
    pushNum(
      items,
      `wallet.trade.${index}.volume_usd`,
      "/onchain/networks/solana/wallets/{address}/trades",
      "wallet trade volume",
      row.volume_in_usd ?? row.volume_usd,
    );
  });
}

function addCoinCategories(items: EvidenceItem[], coin: unknown) {
  if (items.some((item) => item.id.startsWith("category."))) return;
  if (!isRecord(coin) || !Array.isArray(coin.categories)) return;
  const names = coin.categories.filter((name): name is string => typeof name === "string" && name.trim() !== "");
  names.slice(0, 8).forEach((name, index) => {
    items.push(
      evidenceItem({
        id: `category.${index}`,
        source: "/coins/{id}",
        label: "category",
        value: name,
      }),
    );
  });
}

export function assembleEvidence(
  asset: ResolvedAsset,
  sources: RawSources,
  gaps: EvidenceGap[],
  generatedAt = new Date().toISOString(),
): EvidencePacket {
  const items: EvidenceItem[] = [];
  addPrice(items, sources.simplePrice, asset.coinId);
  addDerivatives(items, sources.derivatives, asset.coinId);
  addInsights(items, sources.insights);
  addToken(items, sources.tokenData, sources.tokenInfo);
  addHolders(items, sources.topHolders);
  addPools(items, sources.pools);
  addTrades(items, sources.trades);
  addCoinCategories(items, sources.coin);
  addWallet(items, gaps, sources.walletPnl, sources.walletTrades, asset.mint);
  if (!items.some((item) => item.id.startsWith("category."))) {
    gaps.push({ source: "categories", error: "not available for this asset" });
  }
  return { generatedAt, asset, items, gaps };
}

export function spotOf(packet: EvidencePacket): { id: string; value: number; raw: string } | null {
  for (const id of ["price.usd", "token.price_usd", "deriv.primary.index", "deriv.primary.price"]) {
    const item = findItem(packet, id);
    const raw = item ? quoted(item) : null;
    if (item && typeof item.value === "number" && raw) return { id, value: item.value, raw };
  }
  return null;
}

export function appendThesisFacts(packet: EvidencePacket, thesis: ThesisInput): EvidencePacket {
  const items = [...packet.items];
  const source = "thesis";
  const add = (id: string, label: string, value: number) => {
    items.push(evidenceItem({ id, source, label, raw: formatNum(value) }));
  };
  add("thesis.entry", "entry", thesis.entry);
  add("thesis.invalidation", "invalidation", thesis.invalidation);
  if (thesis.target != null) add("thesis.target", "target", thesis.target);
  add("thesis.equity", "equity", thesis.equity);
  add("thesis.risk_pct", "riskPct", thesis.riskPct);
  add("thesis.risk_percent", "risk percent", thesis.riskPercent);
  add("thesis.risk_usd", "risk usd", thesis.equity * thesis.riskPct);
  const policy: Array<[string, number]> = [
    ["policy.risk_warn", 0.02],
    ["policy.risk_block", 0.05],
    ["policy.entry_divergence", 0.03],
    ["policy.impact_ratio", 0.01],
    ["policy.holder_top10_warn", 40],
    ["policy.holder_top10_block", 70],
    ["policy.developer_holding_warn", 10],
    ["policy.reward_risk_block", 1],
    ["policy.reward_risk_warn", 2],
    ["policy.pool_reserve_multiple", 10],
    ["policy.gt_score_warn", 50],
  ];
  for (const [id, value] of policy) {
    items.push(evidenceItem({ id, source: "policy", label: id, raw: formatNum(value) }));
  }
  return { ...packet, items };
}

async function attempt<T>(source: string, gaps: EvidenceGap[], fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    gaps.push({ source, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function fetchEvidence(assetInput: string, wallet: string | null): Promise<EvidencePacket> {
  const resolved = resolveAssetInput(assetInput);
  const gaps: EvidenceGap[] = [];
  if (!coingeckoConfigured()) {
    gaps.push({ source: "coingecko", error: "COINGECKO_API_KEY is not set" });
    return assembleEvidence(
      { ...resolved, decimals: resolved.mint === WSOL_MINT ? 9 : null },
      {},
      gaps,
    );
  }

  const mint = resolved.mint;
  const [tokenData, tokenInfo, topHolders, pools, trades, walletPnl, walletTrades] = await Promise.all([
    attempt(`/onchain/networks/solana/tokens/${mint}`, gaps, () =>
      cgFetch(`/onchain/networks/solana/tokens/${mint}`),
    ),
    attempt(`/onchain/networks/solana/tokens/${mint}/info`, gaps, () =>
      cgFetch(`/onchain/networks/solana/tokens/${mint}/info`),
    ),
    attempt(`/onchain/networks/solana/tokens/${mint}/top_holders`, gaps, () =>
      cgFetch(`/onchain/networks/solana/tokens/${mint}/top_holders`, { searchParams: { holders: 10 } }),
    ),
    attempt(`/onchain/networks/solana/tokens/${mint}/pools`, gaps, () =>
      cgFetch(`/onchain/networks/solana/tokens/${mint}/pools`),
    ),
    attempt(`/onchain/networks/solana/tokens/${mint}/trades`, gaps, () =>
      cgFetch(`/onchain/networks/solana/tokens/${mint}/trades`),
    ),
    wallet
      ? attempt(`/onchain/wallets/${wallet}/pnl`, gaps, () =>
          cgFetch(`/onchain/wallets/${wallet}/pnl`, { searchParams: { networks: "solana", per_page: 20 } }),
        )
      : Promise.resolve(null),
    wallet
      ? attempt(`/onchain/networks/solana/wallets/${wallet}/trades`, gaps, () =>
          cgFetch(`/onchain/networks/solana/wallets/${wallet}/trades`, {
            searchParams: { per_page: 10, token: mint },
          }),
        )
      : Promise.resolve(null),
  ]);

  let coinId = resolved.coinId ?? readCoinId(tokenInfo) ?? readCoinId(tokenData);
  let coin: unknown = null;
  if (!coinId && !isSolAsset(assetInput)) {
    coin = await attempt(`/coins/solana/contract/${mint}`, gaps, () =>
      cgFetch(`/coins/solana/contract/${mint}`, { searchParams: COIN_QUERY }),
    );
    if (isRecord(coin)) coinId = str(coin.id);
  }

  const needCoinCategories = !hasCategories(tokenInfo);
  const [simplePrice, derivatives, insights, coinPayload] = await Promise.all([
    coinId
      ? attempt("/simple/price", gaps, () =>
          cgFetch("/simple/price", {
            searchParams: {
              ids: coinId,
              vs_currencies: "usd",
              include_24hr_change: "true",
              include_24hr_vol: "true",
              include_market_cap: "true",
            },
          }),
        )
      : Promise.resolve(null),
    coinId
      ? attempt("/derivatives", gaps, () =>
          cgFetch("/derivatives", {
            searchParams: {
              coin_ids: coinId,
              contract_type: "perpetual",
              order: "open_interest_desc",
              per_page: 10,
            },
          }),
        )
      : Promise.resolve(null),
    coinId
      ? attempt("/insights", gaps, () =>
          cgFetch("/insights", { searchParams: { coin_id: coinId, per_page: 5 } }),
        )
      : Promise.resolve(null),
    coinId && needCoinCategories
      ? attempt(`/coins/${coinId}`, gaps, () => cgFetch(`/coins/${coinId}`, { searchParams: COIN_QUERY }))
      : Promise.resolve(coin),
  ]);

  if (!coinId) {
    gaps.push({ source: "/simple/price", error: "CoinGecko coin id unavailable for this mint" });
    gaps.push({ source: "/derivatives", error: "CoinGecko coin id unavailable for this mint" });
    gaps.push({ source: "/insights", error: "CoinGecko coin id unavailable for this mint" });
  }

  const symbol = readSymbol(tokenInfo) ?? readSymbol(tokenData) ?? resolved.symbol;
  return assembleEvidence(
    {
      ...resolved,
      coinId,
      symbol,
      decimals: readDecimals(tokenInfo, tokenData, mint),
    },
    {
      simplePrice,
      derivatives,
      insights,
      tokenData,
      tokenInfo,
      topHolders,
      pools,
      trades,
      coin: coinPayload,
      walletPnl,
      walletTrades,
    },
    gaps,
  );
}
