import { test } from "node:test";
import assert from "node:assert/strict";
import type { TokenInfo, TokenWindow } from "../../chain/tokens.ts";
import { blueChip, gainers, majorList, trendingNow } from "../lists.ts";

const SOL = "So11111111111111111111111111111111111111112";
const NOW = Date.parse("2026-12-31T00:00:00Z");

function win(over: Partial<TokenWindow> = {}): TokenWindow {
  return {
    priceChangePct: 10, buyVolumeUsd: 30_000, sellVolumeUsd: 30_000, buyOrganicUsd: 20_000, sellOrganicUsd: 20_000,
    buys: 100, sells: 100, buyers: null, sellers: null, traders: 120, ...over,
  } as TokenWindow;
}

function coin(mint: string, over: Partial<TokenInfo> = {}, h1: Partial<TokenWindow> | null = {}): TokenInfo {
  return {
    mint, symbol: mint, name: mint, decimals: 6, verified: false, organicScore: 60,
    holderCount: 500, liquidityUsd: 50_000, priceUsd: 0.01, mcap: null, fdv: 500_000,
    audit: null, lifecycle: "graduated", launchpad: null, graduatedAt: null, dev: null, createdAt: null,
    volume24hUsd: 100_000, traders24h: null, change24h: 0, icon: null,
    windows: { "5m": null, "1h": h1 === null ? null : win(h1), "4h": null, "24h": null },
    ...over,
  } as TokenInfo;
}

test("trending ranks real trading for the coin's size, not raw volume", () => {
  const small = coin("small", { fdv: 200_000 }); // 40K organic on a 200K coin
  const big = coin("big", { fdv: 50_000_000 }, { buyOrganicUsd: 500_000, sellOrganicUsd: 500_000 }); // 1M on 50M
  assert.deepEqual(trendingNow([big, small], "1h").map((t) => t.mint), ["small", "big"]);
});

test("trending: a coin traded only by wash loops cannot trend", () => {
  const washed = coin("washed", {}, { buyVolumeUsd: 5_000_000, sellVolumeUsd: 5_000_000, buyOrganicUsd: 100, sellOrganicUsd: 100 });
  assert.deepEqual(trendingNow([washed, coin("real")], "1h").map((t) => t.mint), ["real"]);
});

test("trending: a tiny cap cannot divide its way to the top", () => {
  const dust = coin("dust", { fdv: 5_000 }); // treated as 100K
  const mid = coin("mid", { fdv: 100_000 }, { buyOrganicUsd: 30_000, sellOrganicUsd: 30_000 });
  assert.deepEqual(trendingNow([dust, mid], "1h").map((t) => t.mint), ["mid", "dust"]);
});

test("trending and gainers need liquidity and trades, and leave out SOL and dollar coins", () => {
  const thin = coin("thin", { liquidityUsd: 5_000 });
  const quiet = coin("quiet", {}, { buys: 10, sells: 10 });
  const none = coin("none", {}, null);
  const usd = coin("usd", { tags: ["stable"] });
  const sol = coin(SOL);
  assert.deepEqual(trendingNow([thin, quiet, none, usd, sol, coin("ok")], "1h").map((t) => t.mint), ["ok"]);
  assert.deepEqual(gainers([thin, quiet, none, usd, sol, coin("ok")], "1h").map((t) => t.mint), ["ok"]);
});

test("gainers: biggest move up first, and nothing that fell", () => {
  const a = coin("a", {}, { priceChangePct: 40 });
  const b = coin("b", {}, { priceChangePct: 300 });
  const down = coin("down", {}, { priceChangePct: -20 });
  assert.deepEqual(gainers([a, down, b], "1h").map((t) => t.mint), ["b", "a"]);
});

test("blue chip: old, large, widely held, verified, honestly traded", () => {
  const ok = coin("ok", { verified: true, createdAt: "2026-06-01T00:00:00Z", fdv: 40_000_000, holderCount: 50_000, liquidityUsd: 1_000_000, organicScore: 80 });
  assert.equal(blueChip(ok, NOW), true);
  assert.equal(blueChip({ ...ok, createdAt: "2026-12-20T00:00:00Z" }, NOW), false);
  assert.equal(blueChip({ ...ok, verified: false }, NOW), false);
  assert.equal(blueChip({ ...ok, holderCount: 2_000 }, NOW), false);
  assert.equal(blueChip({ ...ok, fdv: 2_000_000 }, NOW), false);
  assert.equal(blueChip({ ...ok, organicScore: 10 }, NOW), false);
  assert.equal(blueChip({ ...ok, createdAt: null }, NOW), false);
});

test("major: the fixed majors plus blue chips, largest first, nothing twice", () => {
  const solT = coin(SOL, { fdv: 30_000_000_000 });
  const chip = coin("chip", { verified: true, createdAt: "2026-01-01T00:00:00Z", fdv: 40_000_000, holderCount: 50_000, liquidityUsd: 1_000_000, organicScore: 80 });
  assert.deepEqual(majorList([solT], [solT, chip, coin("junk")], NOW).map((t) => t.mint), [SOL, "chip"]);
});
