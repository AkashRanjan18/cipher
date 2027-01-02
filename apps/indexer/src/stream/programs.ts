/**
 * Every Solana program whose trades and launches cipher reads from the
 * whole-chain stream (2 Jan 2027, the user: "all the coins launched on
 * Solana and all the launchpads on Solana").
 *
 * Each address was checked on mainnet the day it was added: it exists and
 * is executable. The stream is filtered to transactions that touch any of
 * them, which includes trades routed through Jupiter, DFlow, OKX or a
 * terminal's own router, because the routed swap still invokes the pool's
 * program.
 *
 * cipher: a new launchpad or exchange is one line here. Its trades are read
 * by the generic rule in swaps.ts (pool balances before and after), so no
 * per-program decoder is needed for prices and volume.
 */

export const LAUNCHPADS = {
  pumpfun: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",
  launchlab: "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj", // Raydium LaunchLab: LetsBonk and others
  meteoraDbc: "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN", // Meteora bonding curve: Bags, Believe and others
  moonshot: "MoonCVVNZFSYkqNXP6bxHLPL6QQJiMagDL3qcqUQTrG",
  boop: "boop8hVGQGqehUK2iVEMEnMrL5RbjywRzHKBmBE7ry4",
} as const;

export const EXCHANGES = {
  pumpswap: "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  raydiumV4: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  raydiumClmm: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  raydiumCpmm: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  orca: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  meteoraDlmm: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  meteoraDammV1: "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB",
  meteoraDammV2: "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
} as const;

export type Venue = keyof typeof LAUNCHPADS | keyof typeof EXCHANGES;

export const VENUE_OF: Record<string, Venue> = Object.fromEntries(
  [...Object.entries(LAUNCHPADS), ...Object.entries(EXCHANGES)].map(([name, id]) => [id, name as Venue]),
);

export const LAUNCHPAD_IDS = new Set<string>(Object.values(LAUNCHPADS));

/** What the stream subscribes to: any transaction touching one of these. */
export const WATCHED_PROGRAMS: string[] = [...Object.values(LAUNCHPADS), ...Object.values(EXCHANGES)];

/** Coins a trade can be priced in. Native SOL held as lamports counts as WSOL. */
export const WSOL = "So11111111111111111111111111111111111111112";
export const QUOTES: Record<string, { decimals: number; usd: boolean }> = {
  [WSOL]: { decimals: 9, usd: false },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { decimals: 6, usd: true }, // USDC
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { decimals: 6, usd: true }, // USDT
};
