import { NextResponse } from "next/server";
import { isMintAddress } from "@/lib/asset";
import { fetchReduceOrder } from "@/lib/jupiter";
import type { Side } from "@/lib/types";

function sideOf(value: unknown): Side | null {
  return value === "long" || value === "short" ? value : null;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Expected a JSON object" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const side = sideOf(record.side);
  const mint = typeof record.mint === "string" ? record.mint : "";
  const taker = typeof record.taker === "string" ? record.taker : "";
  const decimals = Number(record.decimals);
  const notional = Number(record.notional);
  const priceUsd = Number(record.priceUsd);
  if (!side || !isMintAddress(mint) || !Number.isInteger(decimals) || !(notional > 0) || !(priceUsd > 0)) {
    return NextResponse.json({ error: "Reduce order is missing a mint, size, or side" }, { status: 400 });
  }
  try {
    const order = await fetchReduceOrder({ side, mint, decimals, notional, priceUsd, taker });
    return NextResponse.json({
      ...order,
      sends: false,
      note: "This transaction is for signature only. ThesisGuard does not send it.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reduce quote failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
