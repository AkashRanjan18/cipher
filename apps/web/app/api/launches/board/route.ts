import { NextResponse } from "next/server";
import { fresh } from "@/lib/cache/fresh";
import { readBoard } from "@/lib/launches/board";

/* Public market data, no account involved. The logic is lib/launches/board.ts. */

export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET() {
  try {
    return NextResponse.json(await fresh("launches:board", 5_000, () => readBoard()));
  } catch {
    return NextResponse.json({ error: "board unavailable" }, { status: 502 });
  }
}
