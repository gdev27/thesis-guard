import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeThesis } from "./analyze";
import { WSOL_MINT } from "./asset";
import { checkCitations } from "./citation";
import { assembleEvidence, evidenceItem } from "./evidence";
import { deleteJournal, readJournal, updateJournal } from "./journal";
import type { AdversarialMemo, EvidencePacket, ThesisInput, TradeOutcome } from "./types";

const thesis: ThesisInput = {
  asset: "SOL",
  side: "long",
  entry: 100,
  invalidation: 95,
  target: 110,
  equity: 10_000,
  riskPct: 0.01,
  riskPercent: 1,
  thesis: "Spot holds the reclaim and funding stays cheap.",
  wallet: null,
};

function packet(): EvidencePacket {
  return assembleEvidence(
    {
      input: "SOL",
      mint: WSOL_MINT,
      coinId: "solana",
      symbol: "SOL",
      decimals: 9,
    },
    {
      simplePrice: { solana: { usd: 100, usd_24h_change: 1.5, usd_24h_vol: 1000, usd_market_cap: 5000 } },
      derivatives: [
        {
          market: "Binance (Futures)",
          symbol: "SOLUSDT",
          coin_id: "solana",
          contract_type: "perpetual",
          funding_rate: 0.004308,
          open_interest: 2_000_000,
          price: "100.5",
          index: 100,
          volume_24h: 2000,
          basis: 0.1,
        },
        {
          market: "Bybit (Futures)",
          symbol: "SOLUSDT",
          coin_id: "solana",
          contract_type: "perpetual",
          funding_rate: 0.001,
          open_interest: 500_000,
          price: "100.4",
          index: 100,
          volume_24h: 800,
          basis: 0.05,
        },
      ],
      tokenInfo: {
        data: {
          attributes: {
            symbol: "SOL",
            decimals: 9,
            coingecko_coin_id: "solana",
            categories: ["Solana Ecosystem"],
            gt_score: 90,
            is_honeypot: false,
            mint_authority: "no",
            freeze_authority: "no",
            holders: { count: 1000, distribution_percentage: { top_10: "32.5" } },
            developer_holding_percentage: "1.2",
          },
        },
      },
      pools: {
        data: [{ attributes: { name: "SOL/USDC", reserve_in_usd: "5000000", volume_usd: { h24: "100000" } } }],
      },
    },
    [],
  );
}

describe("checkCitations", () => {
  it("rejects a number that exists only on an uncited row", () => {
    const evidence: EvidencePacket = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      asset: packet().asset,
      gaps: [],
      items: [
        evidenceItem({ id: "deriv.primary.funding_rate", source: "/derivatives", label: "funding", raw: "0.004308" }),
        evidenceItem({ id: "price.usd", source: "/simple/price", label: "usd price", raw: "100" }),
      ],
    };
    const memo: AdversarialMemo = {
      summary: "The funding print is 0.004308.",
      claims: [{ id: "c1", text: "Spot is 100 while funding is 0.004308.", citations: ["deriv.primary.funding_rate"] }],
    };
    const check = checkCitations(memo, evidence);
    expect(check.ok).toBe(false);
    expect(check.errors.some((error) => error.includes("100"))).toBe(true);
  });

  it("rejects a rescaled percent that is not in the cited text", () => {
    const evidence: EvidencePacket = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      asset: packet().asset,
      gaps: [],
      items: [
        evidenceItem({ id: "deriv.primary.funding_rate", source: "/derivatives", label: "funding", raw: "0.004308" }),
      ],
    };
    const memo: AdversarialMemo = {
      summary: "Carry is 0.4308 percent.",
      claims: [{ id: "c1", text: "Funding is 0.4308 percent.", citations: ["deriv.primary.funding_rate"] }],
    };
    expect(checkCitations(memo, evidence).ok).toBe(false);
  });
});

describe("analyzeThesis", () => {
  it("keeps rules, sizing, and the journal when no LLM key is set", async () => {
    let saved = false;
    const result = await analyzeThesis(thesis, {
      loadEvidence: async () => packet(),
      quote: async () => ({
        priceImpactPctPoints: -0.1,
        priceImpactRatio: 0.001,
        impactUsd: 2,
        inAmount: "2000000000",
        outAmount: "1",
        inputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        outputMint: WSOL_MINT,
      }),
      llmEnabled: () => false,
      complete: async () => {
        throw new Error("LLM should not be called");
      },
      saveJournal: async () => {
        saved = true;
      },
    });
    expect(result.memo.status).toBe("skipped");
    expect(result.sizing.notional).toBeCloseTo(2000);
    expect(result.sizing.fundingDrag24hUsd).toBeCloseTo(25.848);
    expect(result.sizing.jupiter?.impactUsd).toBeCloseTo(2);
    expect(result.rules.some((rule) => rule.id === "funding" && rule.severity === "warn")).toBe(true);
    expect(saved).toBe(true);
  });

  it("retries a bad citation once and then fails closed", async () => {
    let calls = 0;
    const result = await analyzeThesis(thesis, {
      loadEvidence: async () => packet(),
      quote: async () => {
        throw new Error("quote offline");
      },
      llmEnabled: () => true,
      complete: async (_system, user) => {
        calls += 1;
        if (calls === 1) {
          return JSON.stringify({
            summary: "Funding is 9.99 against the long.",
            claims: [{ id: "c1", text: "Funding is 9.99.", citations: ["deriv.primary.funding_rate"] }],
          });
        }
        expect(user).toContain("9.99");
        return JSON.stringify({
          summary: "Still 9.99.",
          claims: [{ id: "c1", text: "Still 9.99.", citations: ["deriv.primary.funding_rate"] }],
        });
      },
      saveJournal: async () => undefined,
    });
    expect(calls).toBe(2);
    expect(result.memo.status).toBe("rejected");
    expect(result.memo.memo).toBeNull();
    expect(result.rules.length).toBeGreaterThan(0);
    expect(result.sizing.notional).toBeCloseTo(2000);
  });
});

describe("journal", () => {
  let dir: string;
  const previous = process.env.JOURNAL_PATH;

  afterEach(async () => {
    if (previous === undefined) delete process.env.JOURNAL_PATH;
    else process.env.JOURNAL_PATH = previous;
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("appends and reads data/journal.json via JOURNAL_PATH", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "thesis-guard-"));
    process.env.JOURNAL_PATH = path.join(dir, "journal.json");
    await analyzeThesis(thesis, {
      loadEvidence: async () => packet(),
      quote: async () => {
        throw new Error("quote offline");
      },
      llmEnabled: () => false,
      complete: async () => {
        throw new Error("no");
      },
      saveJournal: (await import("./journal")).appendJournal,
    });
    const rows = await readJournal();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.symbol).toBe("SOL");
    expect(rows[0]?.notional).toBeCloseTo(2000);
    expect(rows[0]?.memoStatus).toBe("skipped");
  });

  it("stores a reopenable verdict and updates the outcome", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "thesis-guard-"));
    process.env.JOURNAL_PATH = path.join(dir, "journal.json");
    await analyzeThesis(thesis, {
      loadEvidence: async () => packet(),
      quote: async () => {
        throw new Error("quote offline");
      },
      llmEnabled: () => false,
      complete: async () => {
        throw new Error("no");
      },
      saveJournal: (await import("./journal")).appendJournal,
    });
    const [row] = await readJournal();
    expect(row?.verdict).toMatch(/block|watch|clear/);
    expect(row?.positionSentence).toMatch(/This size loses/);
    expect(row?.explainedRules?.length).toBeGreaterThan(0);
    expect(row?.outcome).toBe("open");
    expect(row?.walletBook?.connected).toBe(false);
    const updated = await updateJournal(row?.id ?? "", "stopped");
    expect(updated?.outcome).toBe("stopped");
    expect((await readJournal())[0]?.outcome).toBe("stopped");
    expect(await deleteJournal(row?.id ?? "")).toBe(true);
    expect(await readJournal()).toHaveLength(0);
    expect(await updateJournal(row?.id ?? "", "open")).toBeNull();
    await expect(updateJournal("missing", "nope" as TradeOutcome)).rejects.toThrow(/Outcome/);
  });
});
