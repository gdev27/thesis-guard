import { NextResponse } from "next/server";
import { readJournal } from "@/lib/journal";

export async function GET() {
  try {
    const entries = await readJournal();
    return NextResponse.json({ entries });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Journal unavailable";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
