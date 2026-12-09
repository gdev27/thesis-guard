import { formatNum } from "./numbers";
import type { Side } from "./types";

/** Perpetual funding prints used for the 24h drag. CoinGecko publishes one rate per 8h print. */
export const FUNDING_PRINTS_PER_DAY = 3;

export type PositionSize = {
  notional: number;
  riskUsd: number;
  stopFrac: number;
  stopPercent: number;
  rewardRisk: number | null;
};

/**
 * notional = equity * riskPct / (abs(entry - invalidation) / entry)
 * riskPct is a fraction: 0.01 is 1% of equity.
 */
export function sizePosition(input: {
  equity: number;
  riskPct: number;
  entry: number;
  invalidation: number;
  target?: number | null;
}): PositionSize {
  if (!(input.equity > 0)) throw new Error("equity must be positive");
  if (!(input.riskPct > 0) || input.riskPct > 1) {
    throw new Error("riskPct must be a fraction between 0 and 1");
  }
  if (!(input.entry > 0)) throw new Error("entry must be positive");
  if (!(input.invalidation > 0)) throw new Error("invalidation must be positive");
  const distance = Math.abs(input.entry - input.invalidation);
  if (distance === 0) throw new Error("invalidation must differ from entry");
  const stopFrac = distance / input.entry;
  const riskUsd = input.equity * input.riskPct;
  const notional = (input.equity * input.riskPct) / stopFrac;
  let rewardRisk: number | null = null;
  if (input.target != null) {
    if (!(input.target > 0)) throw new Error("target must be positive");
    const beyond =
      input.target > input.entry
        ? input.entry > input.invalidation
        : input.target < input.entry && input.invalidation > input.entry;
    if (beyond) rewardRisk = Math.abs(input.target - input.entry) / distance;
  }
  return {
    notional,
    riskUsd,
    stopFrac,
    stopPercent: stopFrac * 100,
    rewardRisk,
  };
}

export type FundingDrag = {
  payer: "long" | "short" | "none";
  dragPerIntervalUsd: number;
  drag24hUsd: number;
};

/**
 * fundingRate is the CoinGecko print, applied as a fraction of notional.
 * Positive rate: longs pay shorts. Positive drag means this side pays.
 */
export function fundingDragUsd(
  notional: number,
  fundingRate: number,
  side: Side,
  prints: number = FUNDING_PRINTS_PER_DAY,
): FundingDrag {
  if (!(notional >= 0)) throw new Error("notional must be non-negative");
  if (!Number.isFinite(fundingRate)) throw new Error("fundingRate must be finite");
  if (!Number.isInteger(prints) || prints < 1) throw new Error("prints must be a positive integer");
  const payer: FundingDrag["payer"] =
    fundingRate > 0 ? "long" : fundingRate < 0 ? "short" : "none";
  const signed = side === "long" ? fundingRate : -fundingRate;
  const dragPerIntervalUsd = notional * signed;
  return {
    payer,
    dragPerIntervalUsd,
    drag24hUsd: dragPerIntervalUsd * prints,
  };
}

/** Jupiter `priceImpact` is percentage points: -0.1 means -0.1%. */
export function jupiterImpactFromPoints(notional: number, priceImpactPctPoints: number): number {
  if (!Number.isFinite(priceImpactPctPoints)) throw new Error("price impact must be finite");
  return notional * (Math.abs(priceImpactPctPoints) / 100);
}

/** Deprecated Jupiter `priceImpactPct` is a decimal ratio: 0.001 means 0.1%. */
export function jupiterImpactFromRatio(notional: number, priceImpactRatio: number): number {
  if (!Number.isFinite(priceImpactRatio)) throw new Error("price impact ratio must be finite");
  return notional * Math.abs(priceImpactRatio);
}

export function textNum(n: number): string {
  return formatNum(n);
}
