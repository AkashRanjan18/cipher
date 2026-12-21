import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { database, type Harness } from "../../db/__tests__/harness.ts";
import { ensureUser } from "../../db/accounts.ts";
import { ensureProfile, setFollow, updateProfile } from "../profiles.ts";
import { coinFeed } from "../coin-feed.ts";

/* The Thesis tab is the one place other people's trades in a coin are shown
   beside each other, so it must show only that coin, only real fills, and
   never an amount its trader chose to hide. */

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SOL = "So11111111111111111111111111111111111111112";
const ALICE = "did:privy:alice";
const BOB = "did:privy:bob";
const CAROL = "did:privy:carol";
let h: Harness;

before(async () => {
  h = await database();
});
after(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  for (const u of [ALICE, BOB, CAROL]) {
    await ensureUser(u);
    await ensureProfile(u);
  }
  await updateProfile(BOB, { handle: "bob" });
  await updateProfile(CAROL, { handle: "carol" });
});

async function fill(user: string, id: string, mint: string, ts: number) {
  await h.pg.query(
    `insert into fills (id, user_id, ts, mint, side, qty, price, fee_usd, realised_usd, squawk, source)
     values ($1, $2, $3, $4, 'buy', 1000, 0.000002, 0.1, 0, 'buy bonk', 'sana')`,
    [id, user, ts, mint],
  );
}

test("only this coin, newest first, with whether the viewer follows each trader", async () => {
  await fill(BOB, "f1", BONK, 1);
  await fill(CAROL, "f2", BONK, 2);
  await fill(BOB, "f3", SOL, 3);
  await setFollow(ALICE, "bob", true);
  const rows = await coinFeed(BONK, ALICE, false);
  assert.deepEqual(rows.map((r) => r.id), ["f2", "f1"]);
  assert.deepEqual(rows.map((r) => [r.handle, r.following]), [["carol", false], ["bob", true]]);
});

test("following-only narrows to people the viewer follows; signed out sees nobody followed", async () => {
  await fill(BOB, "f1", BONK, 1);
  await fill(CAROL, "f2", BONK, 2);
  await setFollow(ALICE, "bob", true);
  assert.deepEqual((await coinFeed(BONK, ALICE, true)).map((r) => r.handle), ["bob"]);
  assert.deepEqual(await coinFeed(BONK, null, true), []);
  assert.equal((await coinFeed(BONK, null, false)).length, 2);
});

test("hidden amounts stay hidden here too", async () => {
  await updateProfile(BOB, { hideAmounts: true });
  await fill(BOB, "f1", BONK, 1);
  const [row] = await coinFeed(BONK, null, false);
  assert.equal(row.qty, null);
  assert.equal(row.valueUsd, null);
});
