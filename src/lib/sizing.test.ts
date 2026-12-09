import { describe, expect, it } from "vitest";
import { checkCitations } from "./citation";
import { impactFromOrder } from "./jupiter";
import { fundingDragUsd, sizePosition } from "./sizing";
import type { AdversarialMemo, EvidencePacket } from "./types";

describe("sizePosition", () => {
  it("sizes from stop distance with fractional riskPct", () => {
    const s = sizePosition({
      equity: 10_000,
      riskPct: 0.015,
      entry: 100,
      invalidation: 95,
      target: 110,
    });
    expect(s.riskUsd).toBeCloseTo(150);
    expect(s.stopFrac).toBeCloseTo(0.05);
    expect(s.notional).toBeCloseTo(3000);
    expect(s.rewardRisk).toBeCloseTo(2);
  });
});

describe("impactFromOrder", () => {
  it("treats Jupiter priceImpact as percentage points", () => {
    const impact = impactFromOrder(2000, { priceImpact: -0.1 });
    expect(impact.priceImpactRatio).toBeCloseTo(0.001);
    expect(impact.impactUsd).toBeCloseTo(2);
  });

  it("falls back to the decimal priceImpactPct ratio", () => {
    const impact = impactFromOrder(2000, { priceImpactPct: "0.001" });
    expect(impact.priceImpactPctPoints).toBeNull();
    expect(impact.impactUsd).toBeCloseTo(2);
  });
});
describe("fundingDragUsd", () => {
  it("computes 24h drag", () => {
    const d = fundingDragUsd(3000, 0.0001, "long", 3);
    expect(d.payer).toBe("long");
    expect(d.drag24hUsd).toBeCloseTo(3000 * 0.0001 * 3);
  });
});

describe("checkCitations", () => {
  it("rejects uncited numbers", () => {
    const packet: EvidencePacket = {
      generatedAt: new Date().toISOString(),
      asset: {
        input: "solana",
        mint: "So11111111111111111111111111111111111111112",
        coinId: "solana",
        symbol: "SOL",
        decimals: 9,
      },
      items: [
        {
          id: "a",
          source: "test",
          label: "oi",
          value: 12.5,
          text: "oi percentile 12.5",
        },
      ],
      gaps: [],
    };
    const memo: AdversarialMemo = {
      summary: "Crowding at 12.5",
      claims: [
        { id: "c1", text: "OI percentile is 12.5", citations: ["a"] },
        { id: "c2", text: "Funding is 99.9", citations: ["a"] },
      ],
    };
    const check = checkCitations(memo, packet);
    expect(check.ok).toBe(false);
    expect(check.errors.some((e) => e.includes("99.9"))).toBe(true);
  });
});
