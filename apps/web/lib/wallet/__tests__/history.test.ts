import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, WSOL } from "../history.ts";

const ME = "Me1111111111111111111111111111111111111111";
const THEM = "Them111111111111111111111111111111111111111";
const COIN = "Coin111111111111111111111111111111111111111";

function tx(o: {
  keys: string[];
  pre: number[];
  post: number[];
  fee?: number;
  err?: unknown;
  preT?: { owner: string; mint: string; amount: string }[];
  postT?: { owner: string; mint: string; amount: string }[];
}) {
  const tb = (l?: { owner: string; mint: string; amount: string }[]) =>
    (l ?? []).map((b) => ({ owner: b.owner, mint: b.mint, uiTokenAmount: { amount: b.amount, decimals: 6 } }));
  return {
    blockTime: 1_700_000_000,
    meta: {
      err: o.err ?? null,
      fee: o.fee ?? 5000,
      preBalances: o.pre,
      postBalances: o.post,
      preTokenBalances: tb(o.preT),
      postTokenBalances: tb(o.postT),
    },
    transaction: { signatures: ["sig"], message: { accountKeys: o.keys.map((pubkey) => ({ pubkey })) } },
  };
}

test("a deposit from someone else", () => {
  const r = classify(tx({ keys: [THEM, ME], pre: [9e9, 1e9], post: [8.5e9 - 5000, 1.5e9] }), ME);
  assert.equal(r?.kind, "deposit");
  assert.equal(r?.lamports, 5e8);
  assert.equal(r?.feeLamports, 0, "they paid the fee");
});

test("a withdrawal reads the amount sent, not amount plus fee", () => {
  const r = classify(tx({ keys: [ME, THEM], pre: [2e9, 0], post: [1.5e9 - 5000, 5e8] }), ME);
  assert.equal(r?.kind, "withdrawal");
  assert.equal(r?.lamports, -5e8);
  assert.equal(r?.feeLamports, 5000);
});

test("a buy is SOL out and a coin in, with wrapped SOL counted as SOL", () => {
  const buy = classify(
    tx({
      keys: [ME],
      pre: [2e9],
      post: [2e9 - 5000],
      preT: [{ owner: ME, mint: WSOL, amount: "300000000" }],
      postT: [{ owner: ME, mint: COIN, amount: "1000000" }],
    }),
    ME,
  );
  assert.equal(buy?.kind, "trade");
  assert.equal(buy?.lamports, -3e8);
  assert.deepEqual(buy?.tokens, [{ mint: COIN, amount: "1000000", decimals: 6 }]);
});

test("a sell", () => {
  const r = classify(
    tx({
      keys: [ME],
      pre: [1e9],
      post: [1.4e9 - 5000],
      preT: [{ owner: ME, mint: COIN, amount: "500" }],
      postT: [{ owner: ME, mint: COIN, amount: "0" }],
    }),
    ME,
  );
  assert.equal(r?.kind, "trade");
  assert.equal(r?.tokens[0].amount, "-500");
});

test("someone else's token balances are ignored, failures are marked, fee-only is dropped", () => {
  const theirs = classify(
    tx({ keys: [THEM, ME], pre: [1e9, 1e9], post: [1e9, 1e9], postT: [{ owner: THEM, mint: COIN, amount: "9" }] }),
    ME,
  );
  assert.equal(theirs, null);
  const failed = classify(tx({ keys: [ME], pre: [1e9], post: [1e9 - 5000], err: { InstructionError: [0, "x"] } }), ME);
  assert.equal(failed?.kind, "failed");
  assert.equal(classify(tx({ keys: [ME], pre: [1e9], post: [1e9 - 5000] }), ME), null);
});
