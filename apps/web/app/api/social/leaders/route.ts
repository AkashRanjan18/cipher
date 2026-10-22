import { NextResponse } from "next/server";
import { hasDb } from "@/lib/db/client";
import { leaders } from "@/lib/social/leaders";

/**
 * The leaderboard. Logic in lib/social/leaders.ts.
 *
 * No sign-in needed. It ranks people on what they made OTHER people, from
 * their own public trades — there is nothing here a profile page does not
 * already show anyone, and a ranking you have to sign in to read cannot be
 * the thing that brings anyone in.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasDb()) return NextResponse.json({ error: "no database" }, { status: 503 });
  return NextResponse.json(
    { leaders: await leaders() },
    { headers: { "cache-control": "no-store" } },
  );
}
