/* Real positions booked against a real Postgres (PGlite). */
import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./harness.ts";
import { bookLiveFill, livePositions, recordExecutionReport } from "../live-positions.ts";
import { recordLiveFill } from "../live.ts";

test("a buy then a half sell books cost and profit, and a report is kept once", async () => {
  const h = await database();
  const base = { userId: "did:u", wallet: "W", mint: "M", decimals: 6, feeUsd: 0.1, at: 1 };
  await bookLiveFill({ ...base, side: "buy", qty: BigInt(2_000_000), usd: 20 });
  const p = await bookLiveFill({ ...base, side: "sell", qty: BigInt(1_000_000), usd: 15 });
  assert.equal(p.realisedUsd, 5);
  const got = (await livePositions("did:u")).get("M");
  assert.equal(got?.qty, BigInt(1_000_000));
  assert.equal(got?.costUsd, 10);

  const id = await recordLiveFill({ userId: "did:u", at: 1, wallet: "W", mint: "M", side: "buy", inAmount: "1", outAmount: "2", usd: 20, signature: "sig", ok: true, error: null, said: null });
  assert.ok(typeof id === "number");
  const rep = { liveFillId: id!, userId: "did:u", at: 1, mint: "M", side: "buy" as const, usd: 20, quotedOut: "100", actualOut: "99", quotedPriceUsd: 0.2, fillPriceUsd: 0.202, slippageBps: 100, cipherFeeUsd: 0.1, jupiterFeeUsd: 0.02, latencyMs: 900 };
  await recordExecutionReport(rep);
  await recordExecutionReport(rep);
  const n = await h.pg.query<{ n: number }>("select count(*)::int n from execution_reports");
  assert.equal(n.rows[0].n, 1);
  await h.close();
});
