import { test } from "node:test";
import assert from "node:assert/strict";
import type { TokenInfo } from "../../chain/tokens.ts";
import { addToAll, rebaseAll, withFlows } from "../token-flow.ts";
import { FLOOR_MS } from "../../beads/live-flow.ts";

const win = (bv: number, sv: number, buys: number, sells: number) =>
  ({ priceChangePct: 1, buyVolumeUsd: bv, sellVolumeUsd: sv, buyOrganicUsd: 0, sellOrganicUsd: 0, buys, sells, buyers: null, sellers: null, traders: 1 }) as TokenInfo["windows"]["5m"];
const coin = (over: Partial<TokenInfo> = {}): TokenInfo =>
  ({ mint: "M", priceUsd: 1, volume24hUsd: 3_000, windows: { "5m": win(60, 40, 6, 4), "1h": null, "6h": win(600, 400, 60, 40), "24h": win(2_000, 1_000, 200, 100) }, ...over }) as TokenInfo;
/* SOL at $150: a line's usd / sol = 150. */
const line = (extra: object) => ({ m: "M", usd: 150, sol: 1, ...extra });

test("a live buy is added to every window Jupiter reported, and to 24h volume", () => {
  const f = addToAll(undefined, line({ b: 1, bv: 2 })); // 2 SOL = $300 bought
  const t = withFlows(coin(), f, 0);
  assert.equal(t.windows["5m"]!.buyVolumeUsd, 360);
  assert.equal(t.windows["5m"]!.sellVolumeUsd, 40);
  assert.equal(t.windows["5m"]!.buys, 7);
  assert.equal(t.windows["24h"]!.buys, 201);
  assert.equal(t.volume24hUsd, 3_300);
  assert.equal(t.windows["1h"], null, "a window Jupiter did not report stays unknown");
});

test("a sell lands on the sell side", () => {
  const t = withFlows(coin(), addToAll(undefined, line({ s: 1, sv: 1 })), 0);
  assert.equal(t.windows["5m"]!.sellVolumeUsd, 190);
  assert.equal(t.windows["5m"]!.buyVolumeUsd, 60);
  assert.equal(t.windows["5m"]!.sells, 5);
});

test("when Jupiter reads again late, nothing jumps backwards and nothing is counted twice", () => {
  const old = coin();
  let f = addToAll(undefined, line({ b: 1, bv: 2 }));
  const before = withFlows(old, f, 0);
  /* Jupiter's next read does not include our trade yet. */
  f = rebaseAll(f, old, 1_000)!;
  const late = withFlows(coin(), f, 2_000);
  assert.equal(late.windows["5m"]!.buyVolumeUsd + late.windows["5m"]!.sellVolumeUsd, 400);
  assert.equal(late.windows["5m"]!.buys, before.windows["5m"]!.buys);
  /* It does, a read later: the same figure, not 700. */
  const caught = coin({ windows: { ...coin().windows, "5m": win(360, 40, 7, 4) } });
  assert.equal(withFlows(caught, f, 2_000).windows["5m"]!.buyVolumeUsd, 360);
  /* After the floor expires, Jupiter's own figure stands again. */
  assert.equal(withFlows(coin(), f, 1_000 + FLOOR_MS + 1).windows["5m"]!.buyVolumeUsd, 60);
});

test("no live trades means the same record back", () => {
  const c = coin();
  assert.equal(withFlows(c, undefined, 0), c);
  assert.equal(withFlows(c, addToAll(undefined, line({})), 0), c);
});
