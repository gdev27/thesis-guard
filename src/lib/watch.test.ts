import { describe, expect, it } from "vitest";
import { analyzeThesis } from "./analyze";
import { WSOL_MINT } from "./asset";
import { assembleEvidence } from "./evidence";
import type { EvidencePacket, ThesisInput } from "./types";
import { decisionNote, fingerprintOf, sameFingerprint, stageReduce, toJournalEntry } from "./watch";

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

function packet(spot: number, reserve = "5000000"): EvidencePacket {
  return assembleEvidence(
    {
      input: "SOL",
      mint: WSOL_MINT,
      coinId: "solana",
      symbol: "SOL",
      decimals: 9,
    },
    {
      simplePrice: { solana: { usd: spot, usd_24h_change: 1.5 } },
      pools: {
        data: [{ attributes: { name: "SOL/USDC", reserve_in_usd: reserve, volume_usd: { h24: "100000" } } }],
      },
    },
    [],
  );
}

const deps = {
  quote: async () => {
    throw new Error("quote offline");
  },
  llmEnabled: () => false,
  complete: async () => {
    throw new Error("LLM should not be called");
  },
  saveJournal: async () => undefined,
};

describe("watch fingerprint", () => {
  it("treats the same verdict, blocks, and spot as unchanged", async () => {
    const loadEvidence = async () => packet(100);
    const first = await analyzeThesis(thesis, { ...deps, loadEvidence }, { persist: false });
    const second = await analyzeThesis(thesis, { ...deps, loadEvidence }, { persist: false });
    expect(sameFingerprint(fingerprintOf(first), fingerprintOf(second))).toBe(true);
  });

  it("treats a moved spot as a change and does not write a journal row", async () => {
    let saved = 0;
    const first = await analyzeThesis(
      thesis,
      { ...deps, loadEvidence: async () => packet(100), saveJournal: async () => { saved += 1; } },
      { persist: false },
    );
    const second = await analyzeThesis(
      thesis,
      { ...deps, loadEvidence: async () => packet(101), saveJournal: async () => { saved += 1; } },
      { persist: false },
    );
    expect(saved).toBe(0);
    expect(sameFingerprint(fingerprintOf(first), fingerprintOf(second))).toBe(false);
    expect(decisionNote("watch", fingerprintOf(second), "100")).toMatch(/Spot moved from 100 to 101/);
  });

  it("stages a reduce when spot crosses invalidation or the pool cannot hold the size", async () => {
    const safe = await analyzeThesis(thesis, { ...deps, loadEvidence: async () => packet(100) }, { persist: false });
    expect(stageReduce(safe)).toBeNull();

    const crossed = await analyzeThesis(thesis, { ...deps, loadEvidence: async () => packet(90) }, { persist: false });
    const crossedStage = stageReduce(crossed);
    expect(crossed.desk.level).toBe("block");
    expect(crossedStage?.side).toBe("short");
    expect(crossedStage?.summary).toMatch(/not send/i);

    const thin = await analyzeThesis(thesis, { ...deps, loadEvidence: async () => packet(100, "100") }, { persist: false });
    expect(stageReduce(thin)?.reason).toMatch(/pool/i);
    expect(toJournalEntry(thin).fingerprint?.verdict).toBe("block");
  });

  it("withholds a rejected memo on a watch pass", async () => {
    const result = await analyzeThesis(
      thesis,
      {
        ...deps,
        loadEvidence: async () => packet(100),
        llmEnabled: () => true,
        complete: async () =>
          JSON.stringify({
            summary: "Funding is 9.99.",
            claims: [{ id: "c1", text: "Funding is 9.99.", citations: ["price.usd"] }],
          }),
      },
      { persist: false },
    );
    expect(result.memo.status).toBe("rejected");
    expect(result.memo.memo).toBeNull();
  });
});
