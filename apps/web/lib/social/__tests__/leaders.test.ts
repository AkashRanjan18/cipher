import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { database, type Harness } from "../../db/__tests__/harness.ts";
import { ensureUser, loadAccount, saveFill } from "../../db/accounts.ts";
import type { Account } from "../../account/paper.ts";
import { ensureProfile, updateProfile } from "../profiles.ts";
import { leaders, liveSay, recordSay, standingOf } from "../leaders.ts";

/*
 * THE RANKING, against a real Postgres.
 *
 * This is the half of the product that cannot be checked by looking at it.
 * The board renders whatever the query returns, and the query is only as good
 * as the attribution underneath it — which is a rule about episodes, written
 * in SQL, spread across two tables and a delete. Everything that can quietly
 * be wrong is in here, so this file is weighted at the rules rather than at
 * the arithmetic:
 *
 *   - an episode starts only on a buy into a FLAT position
 *   - it survives adds and partial sells
 *   - it ENDS when the position goes flat, and a later re-entry is the
 *     trader's own
 *   - a position already open when the sentence was read is not captured
 *   - nobody is ever credited for their own trades
 *
 * The money arithmetic is paper.ts's and is tested there. What is checked
 * here is that the right fills are counted at all.
 */

const SOL = "So11111111111111111111111111111111111111112";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const ALICE = "did:privy:alice";
const BOB = "did:privy:bob";
const CARL = "did:privy:carl";

let h: Harness;

before(async () => {
  h = await database();
});
after(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  for (const u of [ALICE, BOB, CARL]) await ensureUser(u);
  await ensureProfile(ALICE);
  await ensureProfile(BOB);
  await ensureProfile(CARL);
  await updateProfile(ALICE, { handle: "alice" });
  await updateProfile(BOB, { handle: "bob" });
  await updateProfile(CARL, { handle: "carl" });
});

let seq = 0;

/**
 * One trade through the real write path, so the attribution in saveFill is
 * what is under test rather than a hand-written insert that agrees with it.
 *
 * `qty` after the trade is the caller's business: these tests care about when
 * a position exists and when it is flat, which is exactly what decides the
 * episode. Passing 0 means flat, and saveFill deletes the row.
 */
async function trade(
  user: string,
  side: "buy" | "sell",
  mint: string,
  opts: { after: number; qty: number; price: number; fee?: number; realised?: number },
) {
  const a = (await loadAccount(user))!;
  const next: Account = {
    ...a,
    positions:
      opts.after > 0
        ? { ...a.positions, [mint]: { qty: opts.after, costBasis: opts.price } }
        : Object.fromEntries(Object.entries(a.positions).filter(([m]) => m !== mint)),
  };
  seq += 1;
  await saveFill(user, next, {
    id: `f${seq}`,
    ts: 1_700_000_000 + seq,
    mint,
    side,
    qty: opts.qty,
    price: opts.price,
    feeUsd: opts.fee ?? 0,
    realisedUsd: opts.realised ?? 0,
    squawk: "",
    source: "sana",
  });
}

/** Alice's sentence, taken by someone else. */
const take = (taker: string, mint = SOL) =>
  recordSay(ALICE, taker, mint, "buy $500 of sol and stop at 10%", null);

test("a sentence taken, traded and closed puts its author on the board", async () => {
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 5, price: 120, realised: 100 });

  const [top] = await leaders();
  assert.equal(top.handle, "alice");
  assert.equal(top.profitUsd, 100, "what Bob booked, not what Alice did");
  assert.equal(top.takers, 1);
  assert.equal(top.closes, 1);
  assert.equal(top.winPct, 100);
  /* cost = proceeds − fee − realised = 600 − 0 − 100 = 500 in. */
  assert.equal(Math.round(top.returnPct), 20);
});

test("a leader whose takers lost money ranks negative rather than vanishing", async () => {
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 5, price: 60, realised: -200 });

  const [top] = await leaders();
  assert.equal(top.profitUsd, -200);
  assert.equal(top.winPct, 0);
  assert.ok(top.returnPct < 0, "a loss cannot read as a gain");
});

test("nobody is credited for their own trades", async () => {
  // The table refuses it, and recordSay refuses it before the table does.
  assert.equal(await recordSay(ALICE, ALICE, SOL, "buy $500 of sol", null), null);
  await trade(ALICE, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(ALICE, "sell", SOL, { after: 0, qty: 5, price: 200, realised: 500 });
  assert.deepEqual(await leaders(), [], "own P&L is not a ranking");
});

test("an episode survives adds and partial sells, and every close counts", async () => {
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "buy", SOL, { after: 9, qty: 4, price: 110 }); // no second say
  await trade(BOB, "sell", SOL, { after: 4, qty: 5, price: 130, realised: 60 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 4, price: 90, realised: -40 });

  const [top] = await leaders();
  assert.equal(top.closes, 2, "both sells belong to the episode");
  assert.equal(top.profitUsd, 20, "60 booked, 40 given back");
  assert.equal(top.winPct, 50);
});

test("attribution ENDS when the position goes flat — a later re-entry is the trader's own", async () => {
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 5, price: 120, realised: 100 });

  /* Weeks later, on his own judgement. The say is long gone and the position
     row that carried it was deleted when he went flat. */
  await trade(BOB, "buy", SOL, { after: 3, qty: 3, price: 90 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 3, price: 200, realised: 330 });

  const [top] = await leaders();
  assert.equal(top.closes, 1, "only the first round trip was hers");
  assert.equal(top.profitUsd, 100, "the 330 he made alone is his");
});

test("a position already open when the sentence is read is not captured by it", async () => {
  /* Bob bought on his own first. Then he read Alice's sentence about the same
     coin and added. Crediting her with the part he already held would be the
     easiest way in the world to inflate a score. */
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 9, qty: 4, price: 110 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 9, price: 130, realised: 200 });

  assert.deepEqual(await leaders(), [], "an open position keeps its own episode, including none");
});

test("a say only reaches the coin it was about", async () => {
  await take(BOB, SOL);
  await trade(BOB, "buy", BONK, { after: 1_000, qty: 1_000, price: 0.01 });
  await trade(BOB, "sell", BONK, { after: 0, qty: 1_000, price: 0.02, realised: 10 });
  assert.deepEqual(await leaders(), [], "a sentence about SOL says nothing about BONK");
});

test("a say goes stale after an hour", async () => {
  await h.pg.query(
    `insert into says (author_id, taker_id, at, mint, sentence) values ($1, $2, $3, $4, 'old')`,
    [ALICE, BOB, Date.now() - 3_700_000, SOL],
  );
  assert.equal(await liveSay(BOB, SOL), null, "too old to have caused anything");
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 5, price: 120, realised: 100 });
  assert.deepEqual(await leaders(), []);
});

test("the board ranks by what was made for others, and counts takers not trades", async () => {
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 5, price: 110, realised: 50 });
  await take(CARL);
  await trade(CARL, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(CARL, "sell", SOL, { after: 0, qty: 5, price: 130, realised: 150 });

  // Bob's own sentence, taken by Carl, earning less than Alice's.
  await recordSay(BOB, CARL, BONK, "buy $100 of bonk", null);
  await trade(CARL, "buy", BONK, { after: 100, qty: 100, price: 1 });
  await trade(CARL, "sell", BONK, { after: 0, qty: 100, price: 1.1, realised: 10 });

  const board = await leaders();
  assert.deepEqual(
    board.map((l) => [l.handle, l.rank, l.profitUsd]),
    [
      ["alice", 1, 200],
      ["bob", 2, 10],
    ],
  );
  assert.equal(board[0].takers, 2, "two people, three fills");
  assert.equal(board[0].closes, 2);
});

test("standingOf finds a trader below the cut, and nobody for an unknown handle", async () => {
  await take(BOB);
  await trade(BOB, "buy", SOL, { after: 5, qty: 5, price: 100 });
  await trade(BOB, "sell", SOL, { after: 0, qty: 5, price: 120, realised: 100 });

  assert.equal((await standingOf("alice"))?.profitUsd, 100);
  assert.equal(await standingOf("nobody_here"), null);
  assert.equal(await standingOf("not a handle"), null, "validated before it is queried");
});
