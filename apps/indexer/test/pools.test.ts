import { test } from "node:test";
import assert from "node:assert/strict";
import { decode58, encode58, onCurve } from "../src/address.ts";
import { poolFor, PoolTracker } from "../src/pumpswap.ts";
import { TOKENS } from "../src/race-tokens.ts";

test("base58 round-trips, leading zeros included", () => {
  for (const s of ["So11111111111111111111111111111111111111112", "11111111111111111111111111111111", TOKENS[0].mint]) {
    assert.equal(encode58(decode58(s)), s);
  }
});

test("a real wallet address is on the curve; a PDA is not", () => {
  assert.equal(onCurve(decode58("FZRtod7xnmcgC7nJYXeTYR3pkmhhs2AViyHL2vJA7VQb")), true);
  assert.equal(onCurve(decode58(TOKENS[0].pool)), false);
});

test("every graduated token's pool is found from its mint alone", () => {
  /* The ten real pools, looked up independently on 2 Dec 2026. */
  for (const t of TOKENS) assert.equal(poolFor(t.mint), t.pool, t.symbol);
});

const SOL = 1_000_000_000n, TOK = 1_000_000n;

test("a buy: SOL into the pool, tokens out, priced at what was paid", () => {
  const t = new PoolTracker();
  t.start(1_000_000n * TOK, 100n * SOL, 10);
  /* Solana reports the two vaults separately; nothing until both are in. */
  assert.equal(t.update("quote", 101n * SOL, 11), null);
  const trade = t.update("base", 990_000n * TOK, 11)!;
  assert.equal(trade.side, "buy");
  assert.equal(trade.sol, 1);
  assert.ok(Math.abs(trade.priceSol - 1 / 10_000) < 1e-15);
});

test("a sell is priced too; liquidity moves and late news are not trades", () => {
  const t = new PoolTracker();
  t.start(1_000_000n * TOK, 100n * SOL, 10);
  t.update("base", 1_002_000n * TOK, 11);
  assert.equal(t.update("quote", 99_800_000_000n, 11)?.side, "sell");

  /* both vaults grow: someone added liquidity */
  t.update("base", 1_100_000n * TOK, 12);
  assert.equal(t.update("quote", 110n * SOL, 12), null);

  /* an update from an older slot arriving late changes nothing */
  assert.equal(t.update("quote", 1n * SOL, 9), null);
  t.update("base", 1_090_000n * TOK, 13);
  const next = t.update("quote", 111n * SOL, 13)!;
  assert.ok(Math.abs(next.priceSol - 1 / 10_000) < 1e-15);
});

test("a starting read older than what the stream already showed is ignored", () => {
  const t = new PoolTracker();
  t.update("base", 500n * TOK, 20);
  t.update("quote", 50n * SOL, 20);
  t.start(1n, 1n, 19);
  const trade = t.update("base", 490n * TOK, 21) ?? t.update("quote", 51n * SOL, 21);
  assert.ok(Math.abs(trade!.priceSol - 1 / 10) < 1e-12);
});

test("the pool's SOL is what its quote vault held after the last settled slot", () => {
  const t = new PoolTracker();
  assert.equal(t.quoteSol(), null);
  t.start(1_000_000_000n, 85_000_000_000n, 100);
  assert.equal(t.quoteSol(), 85);
  t.update("base", 990_000_000n, 101);
  assert.equal(t.quoteSol(), 85, "half a slot is not settled");
  const trade = t.update("quote", 86_000_000_000n, 101)!;
  assert.equal(trade.side, "buy");
  assert.equal(t.quoteSol(), 86);
});
