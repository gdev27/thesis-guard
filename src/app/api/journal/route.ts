import { NextRequest, NextResponse } from "next/server";
import { attachWalletPnl, listJournal } from "@/lib/journal";
import { walletPnl } from "@/lib/coingecko";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ entries: listJournal(), attribution: "Data provided by CoinGecko" });
}

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { id?: string; wallet?: string };
  if (!body.id || !body.wallet) {
    return NextResponse.json({ error: "id and wallet required" }, { status: 400 });
  }
  try {
    const pnl = await walletPnl(body.wallet);
    const row = attachWalletPnl(body.id, pnl);
    if (!row) return NextResponse.json({ error: "journal entry not found" }, { status: 404 });
    return NextResponse.json({ entry: row });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "unavailable" },
      { status: 502 },
    );
  }
}
