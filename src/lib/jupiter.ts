import { USDC_MINT } from "./asset";
import { jupiterImpactFromPoints, jupiterImpactFromRatio } from "./sizing";
import { toBaseUnits } from "./numbers";
import type { Side } from "./types";

const ORDER_URL = "https://api.jup.ag/swap/v2/order";

export type JupiterQuote = {
  priceImpactPctPoints: number | null;
  priceImpactRatio: number;
  impactUsd: number;
  inAmount: string;
  outAmount: string;
  inputMint: string;
  outputMint: string;
};

type OrderResponse = {
  priceImpact?: number;
  priceImpactPct?: string;
  inAmount?: string;
  outAmount?: string;
  transaction?: string;
  requestId?: string;
  error?: string;
  message?: string;
};

export function quoteMints(side: Side, mint: string): { inputMint: string; outputMint: string } {
  if (side === "long") return { inputMint: USDC_MINT, outputMint: mint };
  return { inputMint: mint, outputMint: USDC_MINT };
}

export function quoteAmount(input: {
  side: Side;
  notional: number;
  priceUsd: number;
  decimals: number;
}): string {
  if (input.side === "long") return toBaseUnits(input.notional, 6);
  if (!(input.priceUsd > 0)) throw new Error("Spot price required to size a short quote");
  return toBaseUnits(input.notional / input.priceUsd, input.decimals);
}

export function impactFromOrder(
  notional: number,
  order: { priceImpact?: number; priceImpactPct?: string },
): { priceImpactPctPoints: number | null; priceImpactRatio: number; impactUsd: number } {
  if (typeof order.priceImpact === "number" && Number.isFinite(order.priceImpact)) {
    const priceImpactRatio = Math.abs(order.priceImpact) / 100;
    return {
      priceImpactPctPoints: order.priceImpact,
      priceImpactRatio,
      impactUsd: jupiterImpactFromPoints(notional, order.priceImpact),
    };
  }
  if (order.priceImpactPct != null && Number.isFinite(Number(order.priceImpactPct))) {
    const priceImpactRatio = Math.abs(Number(order.priceImpactPct));
    return {
      priceImpactPctPoints: null,
      priceImpactRatio,
      impactUsd: jupiterImpactFromRatio(notional, priceImpactRatio),
    };
  }
  throw new Error("Jupiter quote did not include price impact");
}

export async function fetchJupiterQuote(input: {
  side: Side;
  mint: string;
  decimals: number;
  notional: number;
  priceUsd: number;
}): Promise<JupiterQuote> {
  if (input.mint === USDC_MINT) throw new Error("Cannot quote USDC against itself");
  const { inputMint, outputMint } = quoteMints(input.side, input.mint);
  const amount = quoteAmount(input);
  const url = new URL(ORDER_URL);
  url.searchParams.set("inputMint", inputMint);
  url.searchParams.set("outputMint", outputMint);
  url.searchParams.set("amount", amount);
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.JUPITER_API_KEY) headers["x-api-key"] = process.env.JUPITER_API_KEY;
  const res = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const body = (await res.json().catch(() => ({}))) as OrderResponse;
  if (!res.ok) {
    throw new Error(body.error || body.message || `Jupiter ${res.status}`);
  }
  const impact = impactFromOrder(input.notional, body);
  return {
    ...impact,
    inAmount: body.inAmount ?? amount,
    outAmount: body.outAmount ?? "",
    inputMint,
    outputMint,
  };
}

export async function fetchReduceOrder(input: {
  side: Side;
  mint: string;
  decimals: number;
  notional: number;
  priceUsd: number;
  taker: string;
}): Promise<{
  transaction: string;
  requestId: string;
  inAmount: string;
  outAmount: string;
  inputMint: string;
  outputMint: string;
}> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.taker)) throw new Error("Wallet address is invalid");
  const { inputMint, outputMint } = quoteMints(input.side, input.mint);
  const amount = quoteAmount(input);
  const url = new URL(ORDER_URL);
  url.searchParams.set("inputMint", inputMint);
  url.searchParams.set("outputMint", outputMint);
  url.searchParams.set("amount", amount);
  url.searchParams.set("taker", input.taker);
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.JUPITER_API_KEY) headers["x-api-key"] = process.env.JUPITER_API_KEY;
  const res = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const body = (await res.json().catch(() => ({}))) as OrderResponse;
  if (!res.ok) throw new Error(body.error || body.message || `Jupiter ${res.status}`);
  if (!body.transaction || !body.requestId) throw new Error("Jupiter returned a quote without a transaction to sign");
  return {
    transaction: body.transaction,
    requestId: body.requestId,
    inAmount: body.inAmount ?? amount,
    outAmount: body.outAmount ?? "",
    inputMint,
    outputMint,
  };
}
