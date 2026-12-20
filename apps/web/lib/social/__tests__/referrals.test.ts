import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { database, type Harness } from "../../db/__tests__/harness.ts";
import { ensureUser } from "../../db/accounts.ts";
import { applyReferral, ensureProfile, referralSummary } from "../profiles.ts";
import { liveDiscount, referralLevels } from "../referrals.ts";

/* Who earns what, against a real Postgres. These sums become money owed. */

const [A, B, C, D, E] = ["a", "b", "c", "d", "e"].map((x) => `did:privy:${x}`);
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
let h: Harness;
before(async () => { h = await database(); });
after(async () => { await h.close(); });
beforeEach(async () => {
  await h.reset();
  for (const u of [A, B, C, D, E]) { await ensureUser(u); await ensureProfile(u); }
});

const join = async (who: string, under: string) => applyReferral(who, (await ensureProfile(under)).referralCode);
let n = 0;
const paper = (u: string, fee: number) =>
  h.pg.query(`insert into fills (id, user_id, ts, mint, side, qty, price, fee_usd, realised_usd, squawk, source) values ($1,$2,1,$3,'buy',1,1,$4,0,'','sana')`, [`f${++n}`, u, MINT, fee]);
const real = (u: string, cipher: number | null, jupiter: number | null) =>
  h.pg.query(`insert into execution_reports (live_fill_id, user_id, at, mint, side, cipher_fee_usd, jupiter_fee_usd) values ($1,$2,1,$3,'buy',$4,$5)`, [++n, u, MINT, cipher, jupiter]);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("30%, 3% and 2% down three levels, and nothing on the fourth", async () => {
  for (const [who, under] of [[B, A], [C, B], [D, C], [E, D]]) assert.ok("ok" in (await join(who, under)));
  for (const u of [A, B, C, D, E]) await paper(u, 100);
  const l = await referralLevels(A);
  assert.deepEqual(l.map((x) => x.people), [1, 1, 1]);
  near(l[0].paperEarnedUsd, 30);
  near(l[1].paperEarnedUsd, 3);
  near(l[2].paperEarnedUsd, 2);
  const s = await referralSummary(A);
  near(s.earnedUsd, 35);
  near(s.realEarnedUsd, 0);
});

test("one person's many trades are not multiplied by how many people they brought", async () => {
  await join(B, A); await join(C, B); await join(D, B);
  for (let i = 0; i < 3; i++) await paper(B, 10);
  await paper(C, 10); await paper(D, 10);
  const l = await referralLevels(A);
  near(l[0].paperFeesUsd, 30);
  near(l[1].paperFeesUsd, 20);
  assert.equal(l[1].people, 2);
});

test("real trades are counted apart from paper, on the whole fee paid", async () => {
  await join(B, A);
  await paper(B, 50);
  await real(B, 0.8, 0.2);
  const s = await referralSummary(A);
  near(s.realEarnedUsd, 0.3);
  near(s.earnedUsd, 15);
});

test("a real trade cipher earned nothing on owes nobody", async () => {
  await join(B, A);
  await real(B, 0, 1);
  await real(B, null, null);
  near((await referralSummary(A)).realEarnedUsd, 0);
});

test("nobody earns from their own trades, even through a circle", async () => {
  await join(B, A);
  assert.ok("error" in (await join(A, B)), "you cannot join under someone you brought");
  await join(C, B);
  assert.ok("error" in (await join(A, C)), "nor under someone they brought");
  /* A circle already in the table, from before the check existed. */
  await h.pg.query("update profiles set referred_by = $1 where user_id = $2", [B, A]);
  await paper(A, 100);
  near((await referralSummary(A)).earnedUsd, 0);
});

test("a code after the first REAL trade is refused too", async () => {
  await h.pg.query("insert into live_fills (user_id, at, wallet, mint, side, ok) values ($1, 1, 'w', $2, 'buy', true)", [B, MINT]);
  assert.ok("error" in (await join(B, A)));
});

test("the 10% off reaches real trades", async () => {
  assert.equal(await liveDiscount(B), 0);
  await join(B, A);
  assert.equal(await liveDiscount(B), 0.1);
  assert.equal(await liveDiscount("nobody"), 0);
});
