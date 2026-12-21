import { test } from "node:test";
import assert from "node:assert/strict";
import { toTrades } from "../chain/trades.ts";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SOL = "So11111111111111111111111111111111111111112";
const row = (to: string, extra: Record<string, unknown> = {}) => ({
  attributes: {
    block_timestamp: "2026-12-21T03:13:52Z",
    tx_hash: "sig",
    tx_from_address: "wallet",
    to_token_address: to,
    volume_in_usd: "8.72",
    ...extra,
  },
});

test("a trade is a buy when the wallet received this coin, whatever the pool calls it", () => {
  const [buy, sell] = toTrades(MINT, [row(MINT, { kind: "sell" }), row(SOL, { kind: "buy" })]);
  assert.equal(buy.side, "buy");
  assert.equal(sell.side, "sell");
  assert.equal(buy.usd, 8.72);
  assert.equal(buy.ts, Date.parse("2026-12-21T03:13:52Z"));
});

test("anomalous and malformed rows are dropped, not shown as zero", () => {
  const out = toTrades(MINT, [
    row(MINT, { is_anomalous: true }),
    row(MINT, { volume_in_usd: "abc" }),
    row(MINT, { tx_hash: undefined }),
    {},
    row(MINT),
  ]);
  assert.equal(out.length, 1);
});

test("the tape is capped", () => {
  assert.equal(toTrades(MINT, Array.from({ length: 90 }, () => row(MINT)), 40).length, 40);
});
