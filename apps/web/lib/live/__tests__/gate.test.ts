/*
 * The arithmetic that sizes a real trade. Everything else on the live path
 * is a network call; this is the part that decides how much money moves.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { sizeTrade, toBase, isLive, maxUsd, referralBps } from "../gate.ts";

const base = {
  solUsd: 80,
  coinUsd: 0.00002,
  coinDecimals: 5,
  lamports: BigInt(500_000_000), // 0.5 SOL
  held: BigInt(1_234_567_89), // 1234.56789 of the coin
  label: "BONK",
  capUsd: 25,
};

test("a dollar buy spends that many dollars of SOL, to the lamport", () => {
  const r = sizeTrade({ ...base, side: "buy", amount: { kind: "usd", value: 4 } });
  assert.deepEqual(r, { amount: BigInt(50_000_000), usd: 4 });
});

test("a buy the wallet cannot cover is refused with both numbers", () => {
  const r = sizeTrade({ ...base, side: "buy", amount: { kind: "usd", value: 20 }, lamports: BigInt(100_000_000) });
  assert.ok("refusal" in r && /0\.2500 SOL/.test(r.refusal) && /0\.1000/.test(r.refusal));
});

test("nothing over the cap, buying or selling", () => {
  const buy = sizeTrade({ ...base, side: "buy", amount: { kind: "usd", value: 26 } });
  assert.ok("refusal" in buy && /capped at \$25/.test(buy.refusal));
  const sell = sizeTrade({ ...base, side: "sell", amount: { kind: "percentOfPosition", value: 100 }, coinUsd: 1 });
  assert.ok("refusal" in sell && /capped/.test(sell.refusal));
});

test("sell everything is the exact balance, and half is half", () => {
  const all = sizeTrade({ ...base, side: "sell", amount: { kind: "percentOfPosition", value: 100 } });
  assert.ok(!("refusal" in all) && all.amount === base.held);
  const half = sizeTrade({ ...base, side: "sell", amount: { kind: "percentOfPosition", value: 50 } });
  assert.ok(!("refusal" in half) && half.amount === base.held / BigInt(2));
});

test("a sell for more than is held, or of nothing, is refused", () => {
  const more = sizeTrade({ ...base, side: "sell", amount: { kind: "tokens", value: 5000 } });
  assert.ok("refusal" in more && /less than that/.test(more.refusal));
  const none = sizeTrade({ ...base, side: "sell", amount: { kind: "percentOfPosition", value: 100 }, held: BigInt(0) });
  assert.ok("refusal" in none && /hold no BONK/.test(none.refusal));
});

test("no price means no trade", () => {
  const r = sizeTrade({ ...base, side: "buy", amount: { kind: "usd", value: 4 }, coinUsd: 0 });
  assert.ok("refusal" in r);
});

test("base units truncate and never round up", () => {
  assert.equal(toBase(0.123456789123, 9), BigInt(123_456_789));
  assert.equal(toBase(1.999999, 5), BigInt(199_999));
  assert.equal(toBase(0, 9), BigInt(0));
});

test("nobody is live until they are listed", () => {
  const before = process.env.LIVE_USERS;
  delete process.env.LIVE_USERS;
  assert.equal(isLive("did:privy:a"), false);
  process.env.LIVE_USERS = "did:privy:a, did:privy:b";
  assert.equal(isLive("did:privy:b"), true);
  assert.equal(isLive("did:privy:c"), false);
  if (before === undefined) delete process.env.LIVE_USERS;
  else process.env.LIVE_USERS = before;
  assert.equal(maxUsd() > 0, true);
});

test("the fee is the schedule as a rate, inside what Jupiter accepts", () => {
  const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  assert.equal(referralBps(2, BONK), 255, "$0.10 on $2 is 5%, capped at 2.55%");
  assert.equal(referralBps(20, BONK), 200, "2% between $5 and $47.50");
  assert.equal(referralBps(95, BONK), 100, "$0.95 flat on $95 is 1%");
  assert.equal(referralBps(500, BONK), 50, "0.5% from $190");
  assert.equal(referralBps(2000, "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh"), 50, "a major is floored at 0.5%");
  assert.equal(referralBps(20, BONK, 0.1), 180, "10% off for joining with a code");
  assert.equal(referralBps(95, BONK, 0.1), 90);
  assert.equal(referralBps(500, BONK, 0.1), 50, "Jupiter takes no rate under 0.5%, so there is nothing to take off");
});
