import { describe, expect, it } from "vitest";
import { USDC_MINT, WSOL_MINT } from "./asset";
import { appendThesisFacts, assembleEvidence } from "./evidence";
import { evaluateRules } from "./rules";
import { sizePosition } from "./sizing";
import type { RuleFinding, SizingResult, ThesisInput } from "./types";
import { aggregateVerdict, buildDesk, explainRule, formatUsd, groupEvidence } from "./verdict";

const asset = {
  input: "SOL",
  mint: WSOL_MINT,
  coinId: "solana",
  symbol: "SOL",
  decimals: 9,
};

function thesis(overrides: Partial<ThesisInput> = {}): ThesisInput {
  return {
    asset: "SOL",
    side: "long",
    entry: 100,
    invalidation: 95,
    target: null,
    equity: 500,
    riskPct: 0.01,
    riskPercent: 1,
    thesis: "Spot holds the reclaim and funding stays cheap.",
    wallet: null,
    ...overrides,
  };
}

function sizingFor(input: ThesisInput, patch: Partial<SizingResult> = {}): SizingResult {
  return {
    ...sizePosition(input),
    fundingRate: null,
    fundingPayer: null,
    fundingDragPerIntervalUsd: null,
    fundingDrag24hUsd: null,
    jupiter: null,
    ...patch,
  };
}

function rule(partial: Pick<RuleFinding, "id" | "severity" | "title">): RuleFinding {
  return { ...partial, detail: "ignored", citations: [] };
}

describe("aggregateVerdict", () => {
  it("blocks on any block and names only the deciding checks", () => {
    expect(
      aggregateVerdict([
        rule({ id: "invalidation_side", severity: "block", title: "Invalidation is on the wrong side" }),
        rule({ id: "funding", severity: "warn", title: "Funding rate unavailable" }),
      ]),
    ).toEqual({
      level: "block",
      reason: "Blocked because the stop is on the wrong side of entry.",
    });
  });

  it("watches when nothing blocks", () => {
    expect(
      aggregateVerdict([
        rule({ id: "entry_vs_spot", severity: "warn", title: "Spot price missing" }),
        rule({ id: "jupiter_impact", severity: "warn", title: "Jupiter impact unavailable" }),
      ]).reason,
    ).toBe("Watch because spot price is missing and the cost of getting in is unknown.");
  });

  it("is clear when every check passes", () => {
    expect(aggregateVerdict([rule({ id: "risk_budget", severity: "pass", title: "Risk budget is inside policy" })])).toEqual({
      level: "clear",
      reason: "Clear. The stop, size, and market checks are inside policy.",
    });
  });
});

describe("explainRule", () => {
  it("says the risk budget in account dollars and percents", () => {
    const input = thesis();
    const packet = appendThesisFacts(assembleEvidence(asset, {}, []), input);
    const detail = explainRule(
      rule({ id: "risk_budget", severity: "pass", title: "Risk budget is inside policy" }),
      input,
      packet,
      sizingFor(input),
    );
    expect(formatUsd(5)).toMatch(/\$5\.00/);
    expect(detail).toBe(
      `You would lose ${formatUsd(5)} if this stop hits. That is 1% of a ${formatUsd(500)} account. This desk warns above 2% and blocks above 5%.`,
    );
  });

  it("says when a long stop is on the wrong side of entry", () => {
    const input = thesis({ invalidation: 105 });
    const packet = appendThesisFacts(assembleEvidence(asset, {}, []), input);
    const detail = explainRule(
      rule({ id: "invalidation_side", severity: "block", title: "Invalidation is on the wrong side" }),
      input,
      packet,
      sizingFor(input),
    );
    expect(detail).toBe(
      `For a long, the stop at ${formatUsd(105)} is not below the entry at ${formatUsd(100)}. Price would have to move in your favor to reach it.`,
    );
  });
});

describe("wallet pnl", () => {
  const nested = {
    data: {
      attributes: {
        address: "wallet-not-the-mint",
        tokens: [
          { token_address: USDC_MINT, unrealized_pnl_usd: -4, realized_pnl_usd: 9 },
          { token_address: WSOL_MINT, unrealized_pnl_usd: -80, realized_pnl_usd: 3 },
        ],
      },
    },
  };

  it("attaches only the resolved mint", () => {
    const gaps: { source: string; error: string }[] = [];
    const packet = assembleEvidence(
      asset,
      {
        walletPnl: nested,
        walletTrades: {
          data: [
            { attributes: { token_address: USDC_MINT, volume_in_usd: "9" } },
            { attributes: { volume_in_usd: "4" } },
            { attributes: { token_address: WSOL_MINT, volume_in_usd: "2" } },
          ],
        },
      },
      gaps,
    );
    expect(packet.items.find((item) => item.id === "wallet.pnl.unrealized_pnl_usd")?.value).toBe(-80);
    expect(packet.items.find((item) => item.id === "wallet.pnl.realized_pnl_usd")?.value).toBe(3);
    expect(packet.items.some((item) => item.id.startsWith("wallet.") && item.text.includes("-4"))).toBe(false);
    expect(packet.items.some((item) => item.id.startsWith("wallet.") && item.text.includes("9"))).toBe(false);
    expect(gaps.some((gap) => gap.source === "wallet.pnl")).toBe(false);
    const volumes = packet.items.filter((item) => item.id.startsWith("wallet.trade."));
    expect(volumes.map((item) => item.value)).toEqual([4, 2]);
    expect(groupEvidence(packet).find((group) => group.id === "wallet")?.label).toBe("Your wallet");
  });

  it("records a gap instead of borrowing another token", () => {
    const gaps: { source: string; error: string }[] = [];
    const packet = assembleEvidence(
      asset,
      {
        walletPnl: {
          data: [{ attributes: { token_address: USDC_MINT, unrealized_pnl_usd: -4 } }],
        },
      },
      gaps,
    );
    expect(packet.items.some((item) => item.id.startsWith("wallet."))).toBe(false);
    expect(gaps).toContainEqual({ source: "wallet.pnl", error: "no PnL row for this mint" });
  });

  it("does not invent a wallet gap when no wallet was requested", () => {
    const gaps: { source: string; error: string }[] = [];
    const packet = assembleEvidence(asset, {}, gaps);
    expect(packet.items.some((item) => item.id.startsWith("wallet."))).toBe(false);
    expect(gaps.some((gap) => gap.source === "wallet.pnl")).toBe(false);
  });

  it("watches when unrealized loss is larger than the new risk", () => {
    const input = thesis({ wallet: WSOL_MINT });
    const packet = appendThesisFacts(assembleEvidence(asset, { walletPnl: nested }, []), input);
    const sizing = sizingFor(input);
    const desk = buildDesk(input, packet, sizing, evaluateRules(input, packet, sizing));
    const book = desk.rules.find((item) => item.id === "wallet_book");
    expect(book?.severity).toBe("warn");
    expect(book?.detail).toContain("already down");
    expect(book?.detail).toContain(formatUsd(80));
    expect(book?.detail).toContain(formatUsd(5));
    expect(desk.level).toBe("watch");
    expect(desk.reason).toContain("you are already down more on this token than this trade is allowed to lose");
    expect(desk.wallet.note).toContain("this token only");
  });

  it("keeps a smaller unrealized loss inside the risk budget", () => {
    const input = thesis({ wallet: WSOL_MINT, equity: 10_000, riskPercent: 1, riskPct: 0.01 });
    const packet = appendThesisFacts(
      assembleEvidence(
        asset,
        {
          walletPnl: {
            data: [{ attributes: { token_address: WSOL_MINT, unrealized_pnl_usd: -1, realized_pnl_usd: 2 } }],
          },
        },
        [],
      ),
      input,
    );
    const desk = buildDesk(input, packet, sizingFor(input), evaluateRules(input, packet, sizingFor(input)));
    const book = desk.rules.find((item) => item.id === "wallet_book");
    expect(book?.severity).toBe("pass");
    expect(book?.detail).toContain("inside");
  });
});
