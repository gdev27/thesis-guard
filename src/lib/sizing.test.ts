import { describe, expect, it } from "vitest";
import { fundingDragVsOneR, positionSize } from "./sizing";
import { validateClaims } from "./citation";

describe("positionSize", () => {
  it("sizes from stop distance", () => {
    const s = positionSize({
      equity: 10_000,
      riskPct: 1.5,
      entry: 100,
      invalidation: 95,
      direction: "long",
      target: 110,
    });
    expect(s.riskUsd).toBeCloseTo(150);
    expect(s.stopDistancePct).toBeCloseTo(0.05);
    expect(s.notional).toBeCloseTo(3000);
    expect(s.rewardRisk).toBeCloseTo(2);
  });
});

describe("fundingDragVsOneR", () => {
  it("ratios drag", () => {
    expect(fundingDragVsOneR(3000, 0.0001, 24, 150)).toBeCloseTo((3000 * 0.0001 * 24) / 150);
  });
});

describe("validateClaims", () => {
  it("rejects uncited numbers", () => {
    const evidence = [{ id: "a", value: 12.5 }];
    const { ok, rejected } = validateClaims(
      [
        { text: "OI percentile is 12.5", evidenceIds: ["a"] },
        { text: "Funding is 99.9", evidenceIds: ["a"] },
      ],
      evidence,
    );
    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });
});
