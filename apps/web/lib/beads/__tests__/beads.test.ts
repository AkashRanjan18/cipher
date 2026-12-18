import { test } from "node:test";
import assert from "node:assert/strict";
import { GRADUATION_CAP_SOL, bondingProgress, progressFromCapSol } from "../curve.ts";
import { columns, MIGRATED_MIN_CAP, STRETCH_MIN_CAP, type Sources } from "../rows.ts";
import type { TokenInfo } from "../../chain/tokens.ts";
import { mergeToken } from "../jupiter.ts";
import type { BeadToken } from "../rows.ts";

test("a fresh Pump.fun coin is at 0%, a graduating one at 100%", () => {
  /* Launch: 30 SOL / 1,073,000,191 tokens x 1B supply = 27.96 SOL cap. */
  assert.ok(progressFromCapSol(27.96)! < 0.001);
  assert.ok(Math.abs(GRADUATION_CAP_SOL - 410.9) < 0.5, `graduation cap ${GRADUATION_CAP_SOL}`);
  assert.ok(progressFromCapSol(GRADUATION_CAP_SOL)! > 0.999);
  assert.equal(progressFromCapSol(10_000), 1, "never past 100%");
  /* Monotonic: a higher cap is always further along. */
  assert.ok(progressFromCapSol(100)! < progressFromCapSol(200)!);
});

test("progress is only claimed for Pump.fun, and never without a SOL price", () => {
  assert.equal(bondingProgress(20_000, 60, "letsbonk.fun"), null);
  assert.equal(bondingProgress(20_000, null, "pump.fun"), null);
  assert.ok(bondingProgress(0.00002, 60, "pump.fun")! > 0);
});

test("a two-billion-supply coin is placed by its price, not its doubled cap", () => {
  /* Measured 18 Dec 2026: price $0.00002099, SOL $57.84, Jupiter fdv $41,980. */
  const p = bondingProgress(0.00002099, 57.84, "pump.fun")!;
  assert.ok(p > 0.85 && p < 1, `progress ${p}`);
});

const jup = (over: Partial<TokenInfo>): TokenInfo =>
  ({
    mint: "M", symbol: "T", name: "T", decimals: 6, verified: false, organicScore: 0, holderCount: 10,
    liquidityUsd: 1000, priceUsd: 0.00001, mcap: 10_000, fdv: 10_000, audit: null, lifecycle: "bonding",
    launchpad: "pump.fun", graduatedAt: null, dev: null, createdAt: "2026-12-18T00:00:00Z",
    volume24hUsd: null, traders24h: null, change24h: null, icon: null,
    windows: { "5m": null, "1h": null, "4h": null, "24h": null },
    ...over,
  }) as TokenInfo;

const base: Sources = { launches: [], graduations: [], jupiter: {}, live: {}, solUsd: 60, now: Date.parse("2026-12-18T03:00:00Z") };

test("columns follow Axiom's defaults: $15K for Final Stretch, $20K for Migrated, dev at most 20% in New", () => {
  const c = columns({
    ...base,
    jupiter: {
      young: jup({ mint: "young", fdv: 5_000 }),
      close: { ...jup({ mint: "close", fdv: STRETCH_MIN_CAP + 1 }), feesSol: 2 } as TokenInfo,
      greedy: jup({ mint: "greedy", fdv: 5_000, audit: { devBalancePercentage: 35 } as TokenInfo["audit"] }),
      done: jup({ mint: "done", fdv: MIGRATED_MIN_CAP + 1, lifecycle: "graduated", graduatedAt: "2026-12-18T01:00:00Z" }),
      dead: jup({ mint: "dead", fdv: 4, lifecycle: "graduated", graduatedAt: "2026-12-18T02:00:00Z" }),
      sol: jup({ mint: "sol", lifecycle: "legacy", launchpad: null }),
    },
  });
  assert.deepEqual(c.fresh.map((b) => b.mint), ["young"], "a dev holding 35% is hidden from New");
  assert.deepEqual(c.stretch.map((b) => b.mint), ["close"]);
  assert.deepEqual(c.migrated.map((b) => b.mint), ["done"], "a $4 dead pool is not a migration");
});

test("a relay launch shows at once, newest first, and is marked unchecked until Jupiter knows it", () => {
  const c = columns({
    ...base,
    launches: [
      { mint: "a", symbol: "AAA", name: "first", seenAt: base.now - 2_000, price: { usd: 3e-8 * 60, marketCapUsd: 30 * 60 } },
      { mint: "b", symbol: "BBB", name: "second", seenAt: base.now - 1_000, price: null },
    ],
  });
  assert.deepEqual(c.fresh.map((b) => b.mint), ["b", "a"]);
  assert.equal(c.fresh[0].checked, false);
  assert.equal(c.fresh[0].capUsd, null, "no price is a dash, not zero");
  assert.equal(c.fresh[1].launchpad, "pump.fun");
});

test("a graduation heard on the relay moves the coin to Migrated, most recent first", () => {
  const c = columns({
    ...base,
    launches: [{ mint: "x", symbol: "X", name: "x", seenAt: 1, price: null }],
    graduations: [
      { mint: "x", symbol: "X", graduatedAt: base.now - 20_000 },
      { mint: "y", symbol: "Y", graduatedAt: base.now - 10_000 },
      { mint: "old", symbol: "O", graduatedAt: base.now - 300_000 },
    ],
  });
  assert.equal(c.fresh.length, 0);
  assert.deepEqual(c.migrated.map((b) => b.mint), ["y", "x"], "an unread graduation five minutes old is not shown");
});

test("the live relay price wins and the cap moves with it", () => {
  const c = columns({
    ...base,
    jupiter: { m: jup({ mint: "m", priceUsd: 0.000005, fdv: 5_000, launchpad: "letsbonk.fun" }) },
    live: { m: 0.00001 },
  });
  assert.equal(c.fresh[0].priceUsd, 0.00001);
  assert.equal(c.fresh[0].capUsd, 10_000);
});

test("activity comes from the longest window that has trades in it", () => {
  const w = (buys: number, vol: number) => ({
    priceChangePct: null, buyVolumeUsd: vol, sellVolumeUsd: 0, buyOrganicUsd: 0, sellOrganicUsd: 0,
    buys, sells: 0, buyers: null, sellers: null, traders: 0,
  });
  const c = columns({
    ...base,
    jupiter: { m: jup({ mint: "m", launchpad: "letsbonk.fun", windows: { "5m": w(3, 30), "1h": w(9, 90), "4h": null, "24h": null } }) },
  });
  assert.equal(c.fresh[0].window, "1h");
  assert.equal(c.fresh[0].buys, 9);
  assert.equal(c.fresh[0].volumeUsd, 90);
});

test("a live price wildly away from Jupiter's is a misread and is ignored", () => {
  const c = columns({
    ...base,
    jupiter: { m: jup({ mint: "m", priceUsd: 1.5e-7, fdv: 152, launchpad: "letsbonk.fun" }) },
    live: { m: 0.16 },
  });
  assert.equal(c.fresh[0].priceUsd, 1.5e-7);
  assert.equal(c.fresh[0].capUsd, 152);
});

test("a coin months old is not in Final Stretch, and a priced-at-nothing graduation is not a migration", () => {
  const c = columns({
    ...base,
    jupiter: {
      old: jup({ mint: "old", fdv: 12_000_000, launchpad: "stonkfun", createdAt: "2026-08-30T23:29:55Z" }),
      empty: jup({ mint: "empty", priceUsd: 0, fdv: null, lifecycle: "graduated", graduatedAt: "2026-12-18T02:00:00Z" }),
    },
  });
  assert.equal(c.stretch.length + c.fresh.length, 0);
  assert.equal(c.migrated.length, 0);
});

test("fees paid gate Final Stretch and Migrated when the board reports them", () => {
  const t = (over: Partial<BeadToken>) => ({ ...jup({}), ...over }) as BeadToken;
  const c = columns({
    ...base,
    jupiter: {
      pushed: t({ mint: "pushed", fdv: 30_000, feesSol: 0.2 }),
      real: t({ mint: "real", fdv: 30_000, feesSol: 6 }),
      thin: t({ mint: "thin", fdv: 90_000, feesSol: 1, lifecycle: "graduated", graduatedAt: "2026-12-18T01:00:00Z" }),
    },
  });
  assert.deepEqual(c.stretch.map((b) => b.mint), ["real"]);
  assert.ok(c.fresh.some((b) => b.mint === "pushed"), "a pushed coin stays in New Pairs");
  assert.equal(c.migrated.length, 0);
});

test("Jupiter's curve reading wins over the price-derived one, and a silent re-read keeps it", () => {
  const board = { ...jup({ mint: "m", fdv: 5_000 }), bonding: 0.42, feesSol: 3, twitter: "https://x.com/a" } as BeadToken;
  const search = jup({ mint: "m", fdv: 5_000 }) as BeadToken;
  const merged = mergeToken(board, search);
  assert.equal(merged.bonding, 0.42);
  assert.equal(merged.feesSol, 3);
  assert.equal(merged.twitter, "https://x.com/a");
  const c = columns({ ...base, jupiter: { m: merged } });
  assert.equal(c.fresh[0].progress, 0.42);
});

test("a coin over $15K with no fees reported stays in New Pairs", () => {
  const c = columns({ ...base, jupiter: { m: jup({ mint: "m", fdv: 42_000 }) } });
  assert.equal(c.stretch.length, 0);
  assert.deepEqual(c.fresh.map((b) => b.mint), ["m"]);
});

test("launchpads Axiom hides by default are hidden, and an X profile link becomes a handle", () => {
  const t = (over: Partial<BeadToken>) => ({ ...jup({}), ...over }) as BeadToken;
  const c = columns({
    ...base,
    jupiter: {
      dbc: t({ mint: "dbc", launchpad: "met-dbc" }),
      lab: t({ mint: "lab", launchpad: "raydium-launchlab" }),
      pump: t({ mint: "pump", twitter: "https://x.com/paskywallet" }),
      post: t({ mint: "post", twitter: "https://x.com/someone/status/123" }),
      group: t({ mint: "group", twitter: "https://x.com/i/communities/123" }),
    },
  });
  assert.deepEqual(c.fresh.map((b) => b.mint).sort(), ["group", "post", "pump"]);
  assert.equal(c.fresh.find((b) => b.mint === "pump")!.handle, "@paskywallet");
  assert.equal(c.fresh.find((b) => b.mint === "post")!.handle, "@someone", "a post names its author");
  assert.equal(c.fresh.find((b) => b.mint === "group")!.handle, null, "a community names nobody");
});

test("a smaller fees read never lowers the floor", () => {
  const remembered = { ...jup({ mint: "d" }), feesSol: 2.5 } as BeadToken;
  const later = { ...jup({ mint: "d" }), feesSol: 0.69 } as BeadToken;
  assert.equal(mergeToken(remembered, later).feesSol, 2.5);
  assert.equal(mergeToken(undefined, later).feesSol, 0.69);
  assert.equal(mergeToken({ ...jup({}), feesSol: null } as BeadToken, { ...jup({}), feesSol: null } as BeadToken).feesSol, null);
});
