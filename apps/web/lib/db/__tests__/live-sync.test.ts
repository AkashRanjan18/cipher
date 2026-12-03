/*
 * The Jupiter sync end to end against a real Postgres: a stop Jupiter fired
 * while the tab was closed is booked into the position and notified ONCE,
 * however many times (or tabs) the sync runs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./harness.ts";
import { sync } from "../../live/trigger/service.ts";
import { bookLiveFill, livePositions } from "../live-positions.ts";
import { notices } from "../notifications.ts";

const SOL = "So11111111111111111111111111111111111111112";
const COIN = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

const history = {
  orders: [
    {
      id: "ord-1", orderType: "single", orderState: "filled", inputMint: COIN, outputMint: SOL,
      inputUsed: "1000000", outputAmount: "150000000",
      events: [
        { type: "deposit", txSignature: "dep", state: "success" },
        { type: "fill", txSignature: "fill-sig", state: "success", outputAmount: "150000000", orderContext: "stop_loss", timestamp: 1_800_000_000_000 },
      ],
    },
  ],
  pagination: { total: 1, limit: 100, offset: 0 },
};

test("a fired stop is booked and notified exactly once", async () => {
  const h = await database();
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.includes("/orders/history?state=past")) return json(history);
    if (url.includes("/orders/history")) return json({ orders: [], pagination: { total: 0, limit: 100, offset: 0 } });
    if (url.includes("ids=")) return json({ [SOL]: { usdPrice: 100, decimals: 9 }, [COIN]: { usdPrice: 0.00002, decimals: 5 } });
    if (url.includes("assets/search")) return json([{ id: COIN, symbol: "Bonk" }]);
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    /* Bought 2,000,000 base units for $20 earlier. */
    await bookLiveFill({ userId: "did:u", wallet: "W", mint: COIN, decimals: 5, side: "buy", qty: BigInt(2_000_000), usd: 20, feeUsd: 0, at: 1 });

    const first = await sync("did:u", "W", "jwt");
    const again = await sync("did:u", "W", "jwt");
    assert.deepEqual(first, { booked: 1, events: 1 });
    assert.deepEqual(again, { booked: 0, events: 0 }, "the second run finds nothing new");

    const p = (await livePositions("did:u")).get(COIN)!;
    assert.equal(p.qty, BigInt(1_000_000), "half sold by the stop");
    assert.equal(p.costUsd, 10);
    assert.equal(p.realisedUsd, 5, "0.15 SOL at $100 = $15, against $10 of cost");

    const n = await notices("did:u");
    assert.equal(n.items.length, 1);
    assert.equal(n.items[0].title, "Stop loss fired on Bonk");
    assert.equal(n.unread, 1);
  } finally {
    globalThis.fetch = real;
    await h.close();
  }
});
