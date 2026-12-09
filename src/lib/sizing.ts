export type SizeInput = {
  equity: number;
  riskPct: number; // e.g. 1.5 for 1.5%
  entry: number;
  invalidation: number;
  target?: number | null;
  direction: "long" | "short";
};

export type SizeResult = {
  stopDistancePct: number;
  riskUsd: number;
  notional: number;
  units: number;
  rewardRisk: number | null;
  invalidDirection: boolean;
};

export function positionSize(input: SizeInput): SizeResult {
  const { equity, riskPct, entry, invalidation, target, direction } = input;
  const stopDistancePct = Math.abs(entry - invalidation) / entry;
  const riskUsd = equity * (riskPct / 100);
  const invalidDirection =
    direction === "long" ? invalidation >= entry : invalidation <= entry;
  const notional = stopDistancePct > 0 ? riskUsd / stopDistancePct : NaN;
  const units = entry > 0 ? notional / entry : NaN;
  let rewardRisk: number | null = null;
  if (target != null && Number.isFinite(target) && stopDistancePct > 0) {
    const rewardPct = Math.abs(target - entry) / entry;
    rewardRisk = rewardPct / stopDistancePct;
  }
  return { stopDistancePct, riskUsd, notional, units, rewardRisk, invalidDirection };
}

/** Funding drag over horizonHours vs 1R riskUsd using hourly fraction. */
export function fundingDragVsOneR(
  notional: number,
  hourlyFraction: number,
  horizonHours: number,
  riskUsd: number,
): number | null {
  if (!(riskUsd > 0) || !Number.isFinite(hourlyFraction)) return null;
  const drag = Math.abs(notional * hourlyFraction * horizonHours);
  return drag / riskUsd;
}
