import { test } from "node:test";
import assert from "node:assert/strict";
import type { TokenInfo } from "../../chain/tokens.ts";
import { cipherVerified, merge, trending, unverifiedBecause } from "../rank.ts";

const SOL = "So11111111111111111111111111111111111111112";

/* A coin that passes every Cipher verified rule; each test breaks one. */
function coin(mint: string, over: Partial<TokenInfo> = {}): TokenInfo {
  return {
    mint, symbol: mint, name: mint, decimals: 6, verified: true, organicScore: 80,
    holderCount: 5_000, liquidityUsd: 500_000, priceUsd: 2, mcap: null, fdv: null,
    audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersPercentage: 20, devBalancePercentage: null, devMints: null },
    lifecycle: "legacy", launchpad: null, graduatedAt: null, dev: null, createdAt: null,
    volume24hUsd: 1_000_000, traders24h: null, change24h: 0, icon: null,
    windows: { "5m": null, "1h": null, "4h": null, "24h": null },
    ...over,
  } as TokenInfo;
}

test("trending needs liquidity AND volume: one alone does not carry a coin", () => {
  const both = coin("both", { liquidityUsd: 2_000_000, volume24hUsd: 2_000_000 });
  const churned = coin("churned", { liquidityUsd: 30_000, volume24hUsd: 20_000_000 }); // score ~775K
  const idle = coin("idle", { liquidityUsd: 20_000_000, volume24hUsd: 60_000 }); // score ~1.1M
  const thin = coin("thin", { liquidityUsd: 10_000, volume24hUsd: 50_000_000 }); // under the liquidity floor
  assert.deepEqual(trending([churned, idle, both, thin]).map((t) => t.mint), ["both", "idle", "churned"]);
});

test("trending leaves out the majors and stablecoins", () => {
  assert.deepEqual(trending([coin(SOL), coin("x")]).map((t) => t.mint), ["x"]);
});

test("trending leaves out dollar coins, staked SOL and tokenised stocks by Jupiter's tag", () => {
  const list = [coin("usd", { tags: ["stable"] }), coin("jito", { tags: ["lst"] }), coin("nvda", { tags: ["stocks", "rwa"] }), coin("meme", { tags: ["meme"], priceUsd: 0.4 }), coin("usdgo", { priceUsd: 0.9999, change24h: 0.02 })];
  assert.deepEqual(trending(list).map((t) => t.mint), ["meme"]);
});

test("cipher verified: every rule, by name", () => {
  assert.deepEqual(unverifiedBecause(coin("ok")), []);
  assert.deepEqual(unverifiedBecause(coin("a", { verified: false })), ["not verified by Jupiter"]);
  assert.deepEqual(unverifiedBecause(coin("b", { liquidityUsd: 99_000 })), ["liquidity under $100K"]);
  assert.deepEqual(unverifiedBecause(coin("c", { holderCount: 999 })), ["under 1,000 holders"]);
  assert.deepEqual(unverifiedBecause(coin("d", { organicScore: 49 })), ["trading looks manufactured"]);
  /* Unknown authority is not a pass. */
  assert.deepEqual(unverifiedBecause(coin("e", { audit: null })), ["more can still be minted", "wallets can be frozen"]);
  const top = coin("f");
  top.audit = { ...top.audit!, topHoldersPercentage: 51 };
  assert.deepEqual(unverifiedBecause(top), ["top 10 hold over half"]);
});

test("cipher verified lists passing coins, most liquid first", () => {
  const list = cipherVerified([coin("s", { liquidityUsd: 200_000 }), coin("bad", { verified: false }), coin("l", { liquidityUsd: 900_000 })]);
  assert.deepEqual(list.map((t) => t.mint), ["l", "s"]);
});

test("merge keeps the first sighting of a mint", () => {
  const m = merge([coin("a", { priceUsd: 1 })], [coin("a", { priceUsd: 2 }), coin("b")]);
  assert.deepEqual(m.map((t) => [t.mint, t.priceUsd]), [["a", 1], ["b", 2]]);
});
