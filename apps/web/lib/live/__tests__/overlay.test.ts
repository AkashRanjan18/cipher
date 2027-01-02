import { test } from "node:test";
import assert from "node:assert/strict";
import type { TokenInfo } from "../../chain/tokens.ts";
import { liveToken, liveTokens, movedChange, MAX_RATIO } from "../overlay.ts";

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

const win = (pct: number | null) => ({ priceChangePct: pct, buyVolumeUsd: 100, sellVolumeUsd: 50 }) as TokenInfo["windows"]["5m"];
const coin = (over: Partial<TokenInfo> = {}): TokenInfo =>
  ({
    mint: "M",
    symbol: "M",
    name: "M",
    priceUsd: 0.001,
    mcap: 900_000,
    fdv: 1_000_000,
    change24h: 50,
    volume24hUsd: 12_345,
    liquidityUsd: 40_000,
    holderCount: 700,
    windows: { "5m": win(10), "1h": win(-20), "6h": null, "24h": win(50) },
    ...over,
  }) as TokenInfo;

test("a live price moves price, cap and every window's change by the same ratio", () => {
  const t = liveToken(coin(), 0.0011); // +10% on Jupiter's figure
  assert.equal(t.priceUsd, 0.0011);
  near(t.fdv, 1_100_000);
  near(t.mcap, 990_000);
  near(t.change24h, 65); // 1.5 x 1.1 = 1.65
  near(t.windows["5m"]!.priceChangePct, 21); // 1.1 x 1.1 = 1.21
  near(t.windows["1h"]!.priceChangePct, -12); // 0.8 x 1.1 = 0.88
  assert.equal(t.windows["6h"], null);
});

test("volume, liquidity and holders are not price, so they do not move", () => {
  const t = liveToken(coin(), 0.002);
  assert.equal(t.volume24hUsd, 12_345);
  assert.equal(t.liquidityUsd, 40_000);
  assert.equal(t.holderCount, 700);
  assert.equal(t.windows["5m"]!.buyVolumeUsd, 100);
});

test("no live price, a bad one, or a misread-sized jump leaves the record exactly as it was", () => {
  const c = coin();
  assert.equal(liveToken(c, undefined), c);
  assert.equal(liveToken(c, 0), c);
  assert.equal(liveToken(c, NaN), c);
  assert.equal(liveToken(c, 0.001 * (MAX_RATIO + 1)), c);
  assert.equal(liveToken(c, 0.001 / (MAX_RATIO + 1)), c);
  assert.equal(liveToken(coin({ priceUsd: 0 }), 0.001).priceUsd, 0);
});

test("unknown change stays unknown", () => {
  assert.equal(movedChange(null, 1.3), null);
  assert.equal(liveToken(coin({ change24h: null }), 0.0012).change24h, null);
});

test("a list where nothing moved is the same array, so nothing re-renders", () => {
  const list = [coin(), coin({ mint: "N" })];
  assert.equal(liveTokens(list, {}), list);
  const moved = liveTokens(list, { N: 0.0015 });
  assert.notEqual(moved, list);
  assert.equal(moved[0], list[0]);
  assert.equal(moved[1].priceUsd, 0.0015);
});
