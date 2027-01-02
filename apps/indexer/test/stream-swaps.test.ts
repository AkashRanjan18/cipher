import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { swapsOf, launchOf, venues, type RawTx } from "../src/stream/swaps.ts";

const txs: (RawTx & { venue: string })[] = JSON.parse(readFileSync(new URL("./fixtures/stream-txs.json", import.meta.url), "utf8"));

/* The trader's own change in the coin, from the same transaction: an independent check on each swap read from the pool's side. */
function traderCoinDelta(tx: RawTx, mint: string): number {
  const w = tx.accountKeys[0];
  let d = 0;
  for (const [list, sign] of [[tx.postTokenBalances, 1], [tx.preTokenBalances, -1]] as const)
    for (const b of list ?? []) if (b.owner === w && b.mint === mint) d += (sign * Number(b.uiTokenAmount.amount)) / 10 ** b.uiTokenAmount.decimals;
  return d;
}

test("real transactions from 11 venues: most yield a swap, and every swap has sane amounts", () => {
  let withSwap = 0;
  const byVenue: Record<string, number> = {};
  for (const tx of txs) {
    const s = swapsOf(tx);
    if (s.length) withSwap++, (byVenue[tx.venue] = (byVenue[tx.venue] ?? 0) + 1);
    for (const x of s) {
      assert.ok(x.price > 0 && Number.isFinite(x.price), `${tx.signature} price`);
      assert.ok(x.coinAmount > 0 && x.quoteAmount > 0);
    }
  }
  console.log(`swaps found in ${withSwap} of ${txs.length}`, byVenue);
  assert.ok(withSwap >= txs.length * 0.5, `only ${withSwap} of ${txs.length}`);
});

test("when the trader holds the coin directly, the pools' total change matches the trader's", () => {
  /* Summed per coin, because one transaction can buy from two pools at once. Fee accounts take a little, so within 5%. A trade that one pool's read missed (a routed hop through pools sharing an owner) shows as a shortfall, and is allowed to be rare. */
  let checked = 0, agree = 0;
  for (const tx of txs) {
    const byMint = new Map<string, number>();
    for (const s of swapsOf(tx)) byMint.set(s.mint, (byMint.get(s.mint) ?? 0) + (s.side === "buy" ? s.coinAmount : -s.coinAmount));
    for (const [mint, expected] of byMint) {
      const mine = traderCoinDelta(tx, mint);
      if (mine === 0) continue; // routed through another account, nothing to compare
      checked++;
      if (Math.sign(mine) === Math.sign(expected) && Math.abs(mine / expected - 1) < 0.05) agree++;
    }
  }
  console.log(`trader-side check: ${agree} of ${checked} agree within 5%`);
  assert.ok(checked > 10);
  assert.ok(agree / checked >= 0.95, `${agree}/${checked}`);
});

test("venues are read from the logs in order, once each", () => {
  assert.deepEqual(
    venues(["Program 6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P invoke [1]", "Program 6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P invoke [2]", "Program whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc invoke [1]"]),
    ["pumpfun", "orca"],
  );
});

test("liquidity moves and the trader's own accounts are not swaps", () => {
  const base = { signature: "s", slot: 1, accountKeys: ["TRADER", "POOL"], preBalances: [0, 0], postBalances: [0, 0], logMessages: [] };
  const bal = (i: number, mint: string, owner: string, amount: string) => ({ accountIndex: i, mint, owner, uiTokenAmount: { amount, decimals: 6 } });
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  /* Both sides of the pool rose: a deposit. */
  assert.deepEqual(swapsOf({ ...base, preTokenBalances: [bal(2, "COIN", "POOL", "100"), bal(3, USDC, "POOL", "100")], postTokenBalances: [bal(2, "COIN", "POOL", "200"), bal(3, USDC, "POOL", "200")] }), []);
  /* Only the trader's accounts moved. */
  assert.deepEqual(swapsOf({ ...base, preTokenBalances: [bal(2, "COIN", "TRADER", "0")], postTokenBalances: [bal(2, "COIN", "TRADER", "50")] }), []);
  /* A real buy: the pool lost coins and gained USDC. */
  const [b] = swapsOf({ ...base, preTokenBalances: [bal(2, "COIN", "POOL", "1000"), bal(3, USDC, "POOL", "500")], postTokenBalances: [bal(2, "COIN", "POOL", "900"), bal(3, USDC, "POOL", "550")] });
  assert.equal(b.side, "buy");
  assert.equal(b.price, 0.5);
});

test("a launch is found only when a launchpad ran and a mint was initialised", () => {
  const launches = txs.map(launchOf).filter(Boolean);
  console.log(`launches in fixtures: ${launches.length}`, launches.map((l) => l!.venue));
  const none = launchOf({ signature: "s", slot: 1, accountKeys: ["A"], preBalances: [], postBalances: [], logMessages: ["Program log: Instruction: InitializeMint2"] });
  assert.equal(none, null);
});

test("real launches: the coin, the launchpad and the creator, and the creator's first buy is theirs", async () => {
  const { Market } = await import("../src/stream/market.ts");
  const launches: (RawTx & { venue: string; expectMint?: string; expectNone?: boolean })[] = JSON.parse(readFileSync(new URL("./fixtures/stream-launches.json", import.meta.url), "utf8"));
  let found = 0;
  for (const tx of launches) {
    const l = launchOf(tx);
    console.log(tx.venue, l ? `${l.venue} ${l.mint.slice(0, 8)} by ${l.creator.slice(0, 6)}, dev holds ${l.devCoins.toFixed(0)}` : "none");
    /* A graduation mints a position receipt; that is not a new coin. */
    if (tx.expectNone) {
      assert.equal(l, null);
      found++;
      continue;
    }
    if (!l) continue;
    found++;
    assert.equal(l.venue, tx.venue);
    if (tx.expectMint) assert.equal(l.mint, tx.expectMint);
    const m = new Market();
    m.addLaunch(l, 0);
    for (const s of swapsOf(tx)) m.addSwap(s, 150, 0);
    const st = m.stats(l.mint, 150, 0)!;
    if (tx.expectMint) {
      assert.ok(st.devNet! > 0, "the creator's buy in the launch transaction");
      assert.equal(st.snipers, 0);
    }
  }
  assert.equal(found, launches.length);
});
