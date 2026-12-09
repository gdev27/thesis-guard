import { NextRequest, NextResponse } from "next/server";
import { cgFetch } from "@/lib/coingecko";
import { readJournal } from "@/lib/journal";

export async function GET() {
  const entries = await readJournal();
  return NextResponse.json({
    entries: entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    attribution: "Data provided by CoinGecko",
  });
}

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { id?: string; wallet?: string };
  if (!body.id || !body.wallet) {
    return NextResponse.json({ error: "id and wallet required" }, { status: 400 });
  }
  try {
    const pnl = await cgFetch(`/onchain/wallets/${body.wallet}/pnl`, {
      searchParams: { networks: "solana" },
    });
    return NextResponse.json({
      id: body.id,
      walletPnl: pnl,
      note: "PnL is returned live from CoinGecko; journal file is not mutated with fabricated fills.",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "unavailable" },
      { status: 502 },
    );
  }
}
