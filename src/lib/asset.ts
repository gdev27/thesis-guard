import bs58 from "bs58";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export function isMintAddress(value: string): boolean {
  try {
    return bs58.decode(value).length === 32;
  } catch {
    return false;
  }
}

export function isSolAsset(asset: string): boolean {
  const trimmed = asset.trim();
  const lower = trimmed.toLowerCase();
  return lower === "sol" || lower === "wsol" || lower === "solana" || trimmed === WSOL_MINT;
}

export function resolveAssetInput(asset: string): {
  input: string;
  mint: string;
  coinId: string | null;
  symbol: string;
} {
  const input = asset.trim();
  if (!input) throw new Error("Asset is required");
  if (isSolAsset(input)) {
    return { input, mint: WSOL_MINT, coinId: "solana", symbol: "SOL" };
  }
  if (!isMintAddress(input)) {
    throw new Error("Asset must be SOL or a Solana mint address");
  }
  return { input, mint: input, coinId: null, symbol: input.slice(0, 4) };
}
