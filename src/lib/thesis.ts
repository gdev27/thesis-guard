import { isMintAddress } from "./asset";
import type { Side, ThesisInput } from "./types";

function requiredNumber(value: unknown, name: string): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

export function parseThesisBody(body: unknown): ThesisInput {
  if (!body || typeof body !== "object") throw new Error("Expected a JSON object");
  const record = body as Record<string, unknown>;
  const asset = String(record.asset ?? "").trim();
  if (!asset) throw new Error("Asset is required");
  const side = record.side;
  if (side !== "long" && side !== "short") throw new Error("Side must be long or short");
  const entry = requiredNumber(record.entry, "Entry");
  const invalidation = requiredNumber(record.invalidation, "Invalidation");
  const equity = requiredNumber(record.equity, "Equity");
  const riskPercent = requiredNumber(record.riskPercent, "Risk percent");
  if (!(entry > 0)) throw new Error("Entry must be positive");
  if (!(invalidation > 0)) throw new Error("Invalidation must be positive");
  if (invalidation === entry) throw new Error("Invalidation must differ from entry");
  if (!(equity > 0)) throw new Error("Equity must be positive");
  if (!(riskPercent > 0) || riskPercent > 100) throw new Error("Risk percent must be between 0 and 100");
  let target: number | null = null;
  if (record.target !== undefined && record.target !== null && record.target !== "") {
    target = requiredNumber(record.target, "Target");
    if (!(target > 0)) throw new Error("Target must be positive");
  }
  const thesis = String(record.thesis ?? "").trim();
  if (thesis.length < 8) throw new Error("Thesis needs at least a sentence");
  if (thesis.length > 4000) throw new Error("Thesis is too long");
  let wallet: string | null = null;
  if (typeof record.wallet === "string" && record.wallet.trim()) {
    wallet = record.wallet.trim();
    if (!isMintAddress(wallet)) throw new Error("Wallet must be a Solana address");
  }
  return {
    asset,
    side: side as Side,
    entry,
    invalidation,
    target,
    equity,
    riskPercent,
    riskPct: riskPercent / 100,
    thesis,
    wallet,
  };
}
