const cache = new Map<string, { expires: number; data: unknown }>();

function coinGeckoConfig() {
  const plan = (process.env.COINGECKO_API_PLAN || "demo").toLowerCase();
  if (plan === "pro") {
    return {
      base: "https://pro-api.coingecko.com/api/v3",
      header: "x-cg-pro-api-key",
    };
  }
  return {
    base: "https://api.coingecko.com/api/v3",
    header: "x-cg-demo-api-key",
  };
}

export function coingeckoConfigured(): boolean {
  return Boolean(process.env.COINGECKO_API_KEY);
}

function key() {
  const k = process.env.COINGECKO_API_KEY;
  if (!k) throw new Error("COINGECKO_API_KEY is not set");
  return k;
}

export async function cgFetch<T>(
  path: string,
  opts?: { ttlMs?: number; searchParams?: Record<string, string | number | boolean | undefined> },
): Promise<T> {
  const { base, header } = coinGeckoConfig();
  const url = new URL(path.startsWith("http") ? path : `${base}${path}`);
  for (const [k, v] of Object.entries(opts?.searchParams ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const ttl = opts?.ttlMs ?? 30_000;
  const hit = cache.get(url.toString());
  if (hit && hit.expires > Date.now()) return hit.data as T;
  const res = await fetch(url, {
    headers: { accept: "application/json", [header]: key() },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as T;
  cache.set(url.toString(), { expires: Date.now() + ttl, data });
  return data;
}

export function clearCoingeckoCache(): void {
  cache.clear();
}

export function simplePrice(ids: string[]) {
  return cgFetch<Record<string, { usd?: number; usd_24h_change?: number }>>("/simple/price", {
    searchParams: { ids: ids.join(","), vs_currencies: "usd", include_24hr_change: "true" },
  });
}

export function derivatives(coinId: string) {
  return cgFetch<
    Array<{
      market: string;
      symbol: string;
      funding_rate: number;
      open_interest: number;
      volume_24h: number;
      exchange_id: string;
    }>
  >("/derivatives", {
    ttlMs: 60_000,
    searchParams: { coin_ids: coinId, contract_type: "perpetual", per_page: 250 },
  });
}

export function insights(coinId: string) {
  return cgFetch<Array<{ title: string; description: string; posted_at: string }>>("/insights", {
    ttlMs: 120_000,
    searchParams: { coin_id: coinId, per_page: 5 },
  });
}

export function tokenInfo(mint: string) {
  return cgFetch<{ data?: { attributes?: Record<string, unknown> } }>(
    `/onchain/networks/solana/tokens/${mint}/info`,
  );
}

export function topHolders(mint: string) {
  return cgFetch<{ data?: { attributes?: { holders?: Array<Record<string, unknown>> } } }>(
    `/onchain/networks/solana/tokens/${mint}/top_holders`,
  );
}

export function tokenPools(mint: string) {
  return cgFetch<{ data?: Array<{ attributes?: Record<string, unknown>; id?: string }> }>(
    `/onchain/networks/solana/tokens/${mint}/pools`,
  );
}

export function poolTrades(poolAddress: string) {
  return cgFetch<{ data?: Array<{ attributes?: Record<string, unknown> }> }>(
    `/onchain/networks/solana/pools/${poolAddress}/trades`,
    { searchParams: { trade_volume_in_usd_greater_than: 0 } },
  );
}

export function walletPnl(address: string) {
  return cgFetch<unknown>(`/onchain/wallets/${address}/pnl`, {
    searchParams: { networks: "solana" },
  });
}

export function walletTrades(address: string) {
  return cgFetch<unknown>(`/onchain/networks/solana/wallets/${address}/trades`);
}
