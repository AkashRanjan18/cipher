import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../../db/__tests__/harness.ts";
import { createPost, deletePost, listPosts, pinPost, refuseBody, PER_HOUR } from "../posts.ts";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

test("refuseBody: empty, too long, and invite links", () => {
  assert.equal(refuseBody("  "), "Write something first.");
  assert.match(refuseBody("x".repeat(3001)) ?? "", /up to 3,000/);
  assert.match(refuseBody("join https://t.me/pumpgroup") ?? "", /outside group chats/);
  assert.match(refuseBody("discord.gg/abc") ?? "", /outside group chats/);
  assert.equal(refuseBody("chart: https://x.com/someone/status/1"), null);
});

async function setup() {
  const h = await database();
  await h.pg.exec(`
    insert into users (id) values ('did:a'), ('did:b') on conflict do nothing;
    insert into profiles (user_id, handle, referral_code) values ('did:a', 'alice', 'RA'), ('did:b', 'bob', 'RB') on conflict do nothing;
  `);
  await h.pg.exec("truncate posts restart identity");
  return h;
}

test("a post is written, listed by coin and by person, newest first", async () => {
  const h = await setup();
  const a = await createPost("did:a", { body: "first", mint: MINT, symbol: "BONK", priceUsd: 0.00002, capUsd: 1.5e9 }, 1_000);
  const b = await createPost("did:b", { body: "plain thought", mint: null, symbol: null, priceUsd: null, capUsd: null }, 2_000);
  assert.ok(a.ok && b.ok);
  assert.deepEqual((await listPosts({ mint: MINT })).map((p) => p.body), ["first"]);
  assert.deepEqual((await listPosts({})).map((p) => p.handle), ["bob", "alice"]);
  const mine = await listPosts({ handle: "alice" });
  assert.equal(mine[0].capUsd, 1.5e9);
  await h.close();
});

test("the same text twice in three hours is refused; ten an hour is the limit", async () => {
  const h = await setup();
  const blank = { mint: null, symbol: null, priceUsd: null, capUsd: null };
  assert.ok((await createPost("did:a", { body: "gm", ...blank }, 10_000)).ok);
  const again = await createPost("did:a", { body: " gm ", ...blank }, 20_000);
  assert.ok(!again.ok && /exactly this/.test(again.error));
  for (let i = 1; i < PER_HOUR; i++) assert.ok((await createPost("did:a", { body: `n${i}`, ...blank }, 30_000 + i)).ok);
  const over = await createPost("did:a", { body: "one more", ...blank }, 40_000);
  assert.ok(!over.ok && /this hour/.test(over.error));
  await h.close();
});

test("only the author deletes or pins; one pin per person, first on their profile", async () => {
  const h = await setup();
  const blank = { mint: null, symbol: null, priceUsd: null, capUsd: null };
  const one = await createPost("did:a", { body: "old", ...blank }, 1_000);
  const two = await createPost("did:a", { body: "new", ...blank }, 2_000);
  assert.ok(one.ok && two.ok);
  assert.equal(await deletePost("did:b", one.post.id), false);
  assert.equal(await pinPost("did:a", one.post.id, true), true);
  assert.deepEqual((await listPosts({ handle: "alice" })).map((p) => p.body), ["old", "new"]);
  assert.equal(await pinPost("did:a", two.post.id, true), true);
  assert.deepEqual((await listPosts({ handle: "alice" })).filter((p) => p.pinned).map((p) => p.body), ["new"]);
  assert.equal(await deletePost("did:a", two.post.id), true);
  assert.deepEqual((await listPosts({ handle: "alice" })).map((p) => p.body), ["old"]);
  await h.close();
});
