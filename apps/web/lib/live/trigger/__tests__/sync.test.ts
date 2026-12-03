/* Reading Jupiter's order history: a fired stop must book exactly what moved. */
import test from "node:test";
import assert from "node:assert/strict";
import { eventsOf, noticeOf } from "../sync.ts";
import { SOL_MINT } from "../plan.ts";

const COIN = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

test("a stop that fired books a sell: the coins that went in, the SOL that came out", () => {
  const [e] = eventsOf({
    id: "o1", inputMint: COIN, outputMint: SOL_MINT, inputUsed: "5000000", outputAmount: "120000000",
    events: [
      { type: "deposit", txSignature: "d", state: "success" },
      { type: "fill", txSignature: "f", state: "success", outputAmount: "120000000", orderContext: "stop_loss", timestamp: 5 },
      { type: "withdrawal", txSignature: "w", state: "success" },
    ],
  });
  assert.equal(e.event, "fill");
  assert.equal(e.signature, "f");
  assert.deepEqual(e.booking, { mint: COIN, side: "sell", coinQty: BigInt(5_000_000), lamports: BigInt(120_000_000) });
  assert.equal(noticeOf(e, "BONK", 12).title, "Stop loss fired on BONK");
});

test("a limit buy that filled books a buy of the coin for the SOL used", () => {
  const [e] = eventsOf({
    id: "o2", inputMint: SOL_MINT, outputMint: COIN, inputUsed: "200000000", outputAmount: "900000",
    events: [{ type: "fill", txSignature: "f2", state: "success", outputAmount: "900000", orderContext: "buy_below" }],
  });
  assert.deepEqual(e.booking, { mint: COIN, side: "buy", coinQty: BigInt(900_000), lamports: BigInt(200_000_000) });
});

test("two partial fills share the input in proportion to what each delivered", () => {
  const es = eventsOf({
    id: "o3", inputMint: COIN, outputMint: SOL_MINT, inputUsed: "1000", outputAmount: "400",
    events: [
      { type: "fill", txSignature: "a", state: "success", outputAmount: "100" },
      { type: "fill", txSignature: "b", state: "success", outputAmount: "300" },
    ],
  });
  assert.equal(es[0].booking?.coinQty, BigInt(250));
  assert.equal(es[1].booking?.coinQty, BigInt(750));
});

test("failed and pending fills book nothing; expiries and cancels are events without a booking", () => {
  const es = eventsOf({
    id: "o4", inputMint: COIN, outputMint: SOL_MINT,
    events: [
      { type: "fill", txSignature: "x", state: "failed", outputAmount: "1" },
      { type: "expired", timestamp: 9 },
      { type: "cancelled", txSignature: "c" },
    ],
  });
  assert.deepEqual(es.map((e) => [e.event, e.signature, e.booking]), [["expired", "", null], ["cancelled", "c", null]]);
});

test("a history row with no id is ignored rather than guessed at", () => {
  assert.deepEqual(eventsOf({ events: [{ type: "fill", txSignature: "z" }] }), []);
});
