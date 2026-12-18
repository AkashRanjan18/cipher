import { test } from "node:test";
import assert from "node:assert/strict";
import type { TokenInfo, TokenWindow } from "../../chain/tokens.ts";
import { age, breadth, line, matches, sortLines } from "../view.ts";

const win = (o: Partial<TokenWindow>): TokenWindow =>
  ({ priceChangePct: 0, buyVolumeUsd: 0, sellVolumeUsd: 0, buyOrganicUsd: 0, sellOrganicUsd: 0, buys: 0, sells: 0, buyers: null, sellers: null, traders: 0, ...o }) as TokenWindow;

function coin(mint: string, over: Partial<TokenInfo> = {}): TokenInfo {
  return {
    mint, symbol: mint.toUpperCase(), name: `${mint} coin`, decimals: 6, verified: true, organicScore: 80,
    holderCount: 100, liquidityUsd: 1000, priceUsd: 1, mcap: null, fdv: 1000, audit: null,
    lifecycle: "legacy", launchpad: null, graduatedAt: null, dev: null, createdAt: null,
    volume24hUsd: 500, traders24h: null, change24h: 10, icon: null,
    windows: { "5m": null, "1h": win({ priceChangePct: -2, buyVolumeUsd: 30, sellVolumeUsd: 10, buys: 3, sells: 1 }), "4h": null, "24h": null },
    ...over,
  } as TokenInfo;
}

test("a line reads the chosen window", () => {
  const l = line(coin("a"), 1, "1h");
  assert.deepEqual([l.change, l.volume, l.buys, l.sells, l.buyShare], [-2, 40, 3, 1, 0.75]);
});

test("24h falls back to the top-level figures; a missing short window is unknown, not zero", () => {
  const d = line(coin("a"), 1, "24h");
  assert.deepEqual([d.change, d.volume, d.buyShare], [10, 500, null]);
  const m = line(coin("a"), 1, "5m");
  assert.deepEqual([m.change, m.volume], [null, null]);
});

test("sorting: highest first, unknowns always last, rank restores the list order", () => {
  const ls = [line(coin("a", { change24h: 5 }), 1, "24h"), line(coin("b", { change24h: null }), 2, "24h"), line(coin("c", { change24h: 40 }), 3, "24h")];
  assert.deepEqual(sortLines(ls, "change").map((l) => l.token.mint), ["c", "a", "b"]);
  assert.deepEqual(sortLines(ls, "change", false).map((l) => l.token.mint), ["a", "c", "b"]);
  assert.deepEqual(sortLines(sortLines(ls, "change"), "rank").map((l) => l.token.mint), ["a", "b", "c"]);
});

test("breadth counts up, down, total volume and the largest move either way", () => {
  const ls = [line(coin("a", { change24h: 5 }), 1, "24h"), line(coin("b", { change24h: -30 }), 2, "24h"), line(coin("c", { change24h: 0 }), 3, "24h")];
  const b = breadth(ls);
  assert.deepEqual([b.up, b.down, b.volume, b.mover?.token.mint], [1, 1, 1500, "b"]);
});

test("filter by symbol, name or an exact mint; age reads short", () => {
  assert.equal(matches(coin("bonk"), "BON"), true);
  assert.equal(matches(coin("bonk"), "bonk coin"), true);
  assert.equal(matches(coin("bonk"), "xyz"), false);
  const now = Date.parse("2026-12-18T12:00:00Z");
  assert.equal(age("2026-12-18T11:57:00Z", now), "3m");
  assert.equal(age("2026-12-18T07:00:00Z", now), "5h");
  assert.equal(age("2026-12-08T12:00:00Z", now), "10d");
  assert.equal(age(null, now), null);
});
