/* Which real-money buys are refused, and the Jupiter fields that decide it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buyRefusal } from "../safety.ts";
import { fromJupiter } from "../../chain/tokens.ts";

/* The shapes Jupiter actually sends (checked 15 Dec 2026): a live authority is
   its address at the top level, a dead one is `audit.xAuthorityDisabled: true`,
   and `false` is never sent. */
const MEME_FREEZABLE = {
  id: "Frz1111111111111111111111111111111111111111",
  symbol: "TRAP",
  freezeAuthority: "Dev11111111111111111111111111111111111111111",
  audit: { topHoldersPercentage: 40, devMints: 3 },
};
const MEME_CLEAN = {
  id: "Cln1111111111111111111111111111111111111111",
  symbol: "OK",
  audit: { freezeAuthorityDisabled: true, mintAuthorityDisabled: true, topHoldersPercentage: 20, devMints: 1 },
};
const USDC = {
  id: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  symbol: "USDC",
  isVerified: true,
  mintAuthority: "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG",
  freezeAuthority: "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
  audit: { topHoldersPercentage: 25.8, devMints: 1 },
};

test("a live freeze authority is read from the top-level address, not only the audit flag", () => {
  assert.equal(fromJupiter(MEME_FREEZABLE).audit?.freezeAuthorityDisabled, false);
  assert.equal(fromJupiter(USDC).audit?.mintAuthorityDisabled, false);
  assert.equal(fromJupiter(MEME_CLEAN).audit?.freezeAuthorityDisabled, true);
});

test("an unverified coin its creator can freeze is refused, by name", () => {
  const r = buyRefusal(fromJupiter(MEME_FREEZABLE));
  assert.ok(r && r.includes("TRAP") && r.includes("freeze") && r.includes("Nothing was traded"));
});

test("a verified coin with a freeze authority (USDC) is allowed", () => {
  assert.equal(buyRefusal(fromJupiter(USDC)), null);
});

test("a coin with freeze switched off is allowed", () => {
  assert.equal(buyRefusal(fromJupiter(MEME_CLEAN)), null);
});

test("a coin that can't be found is refused rather than guessed at", () => {
  assert.ok(buyRefusal(null)?.includes("Nothing was traded"));
});
