/*
 * The server books a real limit Jupiter filled while every tab was closed:
 * it rotates the person's sealed session ONCE, reads their history, books the
 * buy and rings the bell. A session Jupiter has ended is dropped and said once.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { database } from "./harness.ts";
import { keepSession, accessFor, watchAll } from "../../live/trigger/watch.ts";
import { loadSession } from "../jupiter-sessions.ts";
import { livePositions } from "../live-positions.ts";
import { notices } from "../notifications.ts";
import { unseal } from "../../crypto/seal.ts";

const SOL = "So11111111111111111111111111111111111111112";
const COIN = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

function stubJupiter(opts: { refresh: "ok" | "dead" }) {
  const seen = { refreshes: 0, jwts: new Set<string>() };
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const auth = new Headers(init?.headers).get("authorization");
    if (auth) seen.jwts.add(auth);
    if (url.endsWith("/auth/refresh")) {
      seen.refreshes++;
      if (opts.refresh === "dead") return json({ error: "Refresh token expired, revoked, or reused" }, 401);
      return json({ accessToken: `acc-${seen.refreshes}`, refreshToken: `ref-${seen.refreshes}`, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
    }
    if (url.includes("/orders/history?state=past")) {
      return json({
        orders: [{
          id: "lim-1", orderType: "single", orderState: "filled", inputMint: SOL, outputMint: COIN,
          inputUsed: "100000000", outputAmount: "700000",
          events: [{ type: "fill", txSignature: "fill-1", state: "success", outputAmount: "700000", orderContext: "buy_below", timestamp: 1_800_000_000_000 }],
        }],
        pagination: { total: 1, limit: 100, offset: 0 },
      });
    }
    if (url.includes("/orders/history")) return json({ orders: [], pagination: { total: 0, limit: 100, offset: 0 } });
    if (url.includes("ids=")) return json({ [SOL]: { usdPrice: 150, decimals: 9 }, [COIN]: { usdPrice: 0.00002, decimals: 5 } });
    if (url.includes("assets/search")) return json([{ id: COIN, symbol: "Bonk" }]);
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  return { seen, restore: () => (globalThis.fetch = real) };
}

test("a limit filled with the tab closed is booked and rung by the minute job", async () => {
  process.env.JUP_SESSION_KEY = randomBytes(32).toString("base64");
  const h = await database();
  const j = stubJupiter({ refresh: "ok" });
  try {
    /* Signed in an hour ago: the access token has expired since. */
    await keepSession("did:u", "W", { accessToken: "old-acc", refreshToken: "old-ref", expiresAt: 1 }, 1);
    const stored = await loadSession("did:u");
    assert.ok(stored && !stored.refreshSealed.includes("old-ref"), "the token is not stored in the clear");

    const r = await watchAll(Date.now());
    assert.deepEqual(r, { watched: 1, booked: 1, failed: 0 });
    assert.equal(j.seen.refreshes, 1);
    assert.equal(unseal((await loadSession("did:u"))!.refreshSealed), "ref-1", "the rotated token replaced the old one");

    const p = (await livePositions("did:u")).get(COIN)!;
    assert.equal(p.qty, BigInt(700_000));
    assert.equal(p.costUsd, 15, "0.1 SOL at $150");
    assert.equal((await notices("did:u")).items[0].title, "Limit buy filled: Bonk");

    /* A second run inside the token's 15 minutes neither rotates nor re-books. */
    const again = await watchAll(Date.now());
    assert.equal(again.booked, 0);
    assert.equal(j.seen.refreshes, 1);
  } finally {
    j.restore();
    await h.close();
    delete process.env.JUP_SESSION_KEY;
  }
});

test("the tab and the worker asking at once rotate the refresh token once", async () => {
  process.env.JUP_SESSION_KEY = randomBytes(32).toString("base64");
  const h = await database();
  const j = stubJupiter({ refresh: "ok" });
  try {
    await keepSession("did:u", "W", { accessToken: "a", refreshToken: "r", expiresAt: 1 }, 1);
    const [x, y] = await Promise.all([accessFor("did:u", "W"), accessFor("did:u", "W")]);
    assert.equal(j.seen.refreshes, 1, "a replayed refresh token would get the session revoked");
    assert.equal(x?.token, "acc-1");
    assert.equal(y?.token, "acc-1");
  } finally {
    j.restore();
    await h.close();
    delete process.env.JUP_SESSION_KEY;
  }
});

test("a session Jupiter ended is dropped, and the person is told once", async () => {
  process.env.JUP_SESSION_KEY = randomBytes(32).toString("base64");
  const h = await database();
  const j = stubJupiter({ refresh: "dead" });
  try {
    await keepSession("did:u", "W", { accessToken: "a", refreshToken: "r", expiresAt: 1 }, 1);
    await watchAll(Date.now());
    await watchAll(Date.now());
    assert.equal((await loadSession("did:u"))!.active, false);
    assert.equal(j.seen.refreshes, 1, "a dead session is not retried every minute");
    const n = await notices("did:u");
    assert.equal(n.items.length, 1);
    assert.equal(n.items[0].title, "Reconnect to keep your orders booked");
  } finally {
    j.restore();
    await h.close();
    delete process.env.JUP_SESSION_KEY;
  }
});
