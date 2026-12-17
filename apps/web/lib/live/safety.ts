import type { TokenInfo } from "../chain/tokens.ts";

/**
 * WHICH REAL-MONEY BUYS cipher REFUSES. Sells are never refused.
 *
 * Elsewhere cipher states risks and lets the person decide (tokens.ts risks()).
 * This is the one exception, and it is narrow on purpose: a coin whose creator
 * can freeze it in your wallet, and which Jupiter has not verified. Frozen
 * means you can never sell, so the buy is the whole loss. fomo blocks the same
 * class ("Creator can move funds", "Unsellable token").
 *
 * Verified coins are let through. USDC, cbBTC and the tokenised stocks all
 * keep a freeze authority for regulatory reasons; 34 of Jupiter's top 100
 * trending tokens on 15 Dec 2026 had one, and every one was verified.
 *
 * Unknown means no. If the coin's details can't be read, the buy is refused
 * rather than guessed at. This is real money and a $25 beta.
 *
 * NOT COVERED YET: Token-2022 extensions (permanent delegate, transfer hook,
 * transfer fee). Jupiter's token API does not report them; reading them needs
 * a Solana RPC from the server.
 */

/** The decision, offline and under test. Null means the buy may go ahead. */
export function buyRefusal(token: TokenInfo | null): string | null {
  if (!token) {
    return "I can't find this coin's safety details yet, so I didn't buy it. Nothing was traded.";
  }
  if (token.audit?.freezeAuthorityDisabled === false && !token.verified) {
    return `Not bought: ${token.symbol || "this coin"}'s creator can freeze it in your wallet, so you might never be able to sell. Nothing was traded.`;
  }
  return null;
}
