import { LAUNCHPAD_IDS, QUOTES, VENUE_OF, WSOL, type Venue } from "./programs.ts";

/**
 * EVERY TRADE IN A TRANSACTION, ON ANY EXCHANGE OR LAUNCHPAD (2 Jan 2027).
 *
 * Pure. One transaction in, the swaps it made out.
 *
 * Every Solana transaction carries each token account's balance before and
 * after it ran, and the owner of that account. A pool keeps its coins in
 * accounts its own authority owns. So a swap, on any venue, looks the same:
 * one owner that is not the trader gains one coin and loses the other. Read
 * that, and there is no per-exchange decoder to write or keep up with.
 *
 *   owner X:  coin  -1,000,000     quote  +2.5 SOL    -> someone BOUGHT the coin
 *   owner X:  coin  +1,000,000     quote  -2.5 SOL    -> someone SOLD it
 *
 * Pump.fun-style curves hold their SOL as plain lamports on the curve
 * account itself, not in a token account; when an owner's quote side has
 * no token movement, the owner's own lamport change is used instead.
 *
 * What it will not read, on purpose:
 *   - an owner that moved three or more coins (a multi-hop through pools
 *     sharing one authority, as Raydium v4's do): ambiguous, skipped;
 *   - an owner whose coins moved the same way (liquidity added or removed);
 *   - the trader's own accounts, which move too but are not a pool.
 *
 * cipher: a swap through two pools of one shared authority is missed. The
 * upgrade is pairing vaults by pool address from the instruction accounts.
 */

export interface RawBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

/** The fields of a transaction this reads, as RPC and the gRPC stream both give them. */
export interface RawTx {
  signature: string;
  slot: number;
  /** Every account, in order; from the stream only the first (the fee payer) is filled in. */
  accountKeys: string[];
  /** Where an address sits in the account list, when accountKeys is not complete. */
  findKey?: (address: string) => number;
  preBalances: number[];
  postBalances: number[];
  preTokenBalances?: RawBalance[] | null;
  postTokenBalances?: RawBalance[] | null;
  logMessages?: string[] | null;
}

export interface Swap {
  signature: string;
  slot: number;
  /** Who paid for the transaction: the trader, or the bot acting for them. */
  wallet: string;
  mint: string;
  side: "buy" | "sell";
  /** Whole coins and whole quote units (SOL, or dollars for USDC/USDT). */
  coinAmount: number;
  quoteAmount: number;
  quoteMint: string;
  /** Quote units per coin, at this trade. */
  price: number;
  /** The pool's authority: stands in for the pool until vaults are paired. */
  pool: string;
  /** Known programs the transaction invoked; the first launchpad or exchange is the venue. */
  venue: Venue | null;
  /** The pool's balances after the trade, in whole units, for liquidity. */
  poolCoin: number;
  poolQuote: number;
}

interface Move {
  pre: bigint;
  post: bigint;
  decimals: number;
}

const big = (s: string | undefined) => {
  try {
    return BigInt(s ?? "0");
  } catch {
    return 0n;
  }
};

/** The known programs this transaction invoked, in the order the logs name them. */
export function venues(logs: string[] | null | undefined): Venue[] {
  const out: Venue[] = [];
  for (const l of logs ?? []) {
    const m = /^Program (\w{32,44}) invoke/.exec(l);
    const v = m && VENUE_OF[m[1]];
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

export function swapsOf(tx: RawTx): Swap[] {
  const wallet = tx.accountKeys[0];
  /* owner -> mint -> balance before and after */
  const byOwner = new Map<string, Map<string, Move>>();
  const add = (b: RawBalance, which: "pre" | "post") => {
    if (!b.owner || b.owner === wallet) return;
    const mints = byOwner.get(b.owner) ?? new Map<string, Move>();
    const m = mints.get(b.mint) ?? { pre: 0n, post: 0n, decimals: b.uiTokenAmount.decimals };
    m[which] += big(b.uiTokenAmount.amount);
    mints.set(b.mint, m);
    byOwner.set(b.owner, mints);
  };
  for (const b of tx.preTokenBalances ?? []) add(b, "pre");
  for (const b of tx.postTokenBalances ?? []) add(b, "post");

  const vs = venues(tx.logMessages);
  const venue = vs[0] ?? null;
  const out: Swap[] = [];

  for (const [owner, mints] of byOwner) {
    const moved = [...mints.entries()]
      .filter(([, m]) => m.post !== m.pre)
      .map(([mint, m]) => ({ mint, delta: m.post - m.pre, post: m.post, decimals: m.decimals }));
    const coins = moved.filter((d) => !(d.mint in QUOTES));
    const quotes = moved.filter((d) => d.mint in QUOTES);
    /* Exactly one coin, and at most one quote: anything else is ambiguous. */
    if (coins.length !== 1 || quotes.length > 1) continue;
    const coin = coins[0];
    let quote: { mint: string; delta: bigint; post: bigint; decimals: number } | null = quotes[0] ?? null;

    /* A curve keeps its SOL as lamports on its own account. */
    if (!quote) {
      const i = tx.findKey ? tx.findKey(owner) : tx.accountKeys.indexOf(owner);
      if (i < 0) continue;
      const delta = BigInt(tx.postBalances[i] ?? 0) - BigInt(tx.preBalances[i] ?? 0);
      if (delta === 0n) continue;
      quote = { mint: WSOL, delta, post: BigInt(tx.postBalances[i] ?? 0), decimals: 9 };
    }

    /* Opposite directions, or it was liquidity, not a trade. */
    if (coin.delta === 0n || quote.delta === 0n || (coin.delta > 0n) === (quote.delta > 0n)) continue;

    const coinAmount = Math.abs(Number(coin.delta)) / 10 ** coin.decimals;
    const quoteAmount = Math.abs(Number(quote.delta)) / 10 ** quote.decimals;
    if (!(coinAmount > 0) || !(quoteAmount > 0)) continue;

    out.push({
      signature: tx.signature,
      slot: tx.slot,
      wallet,
      mint: coin.mint,
      /* The pool gave the coin away and took the quote: the trader bought. */
      side: coin.delta < 0n ? "buy" : "sell",
      coinAmount,
      quoteAmount,
      quoteMint: quote.mint,
      price: quoteAmount / coinAmount,
      pool: owner,
      venue,
      poolCoin: Number(coin.post) / 10 ** coin.decimals,
      poolQuote: Number(quote.post) / 10 ** quote.decimals,
    });
  }
  return out;
}

/**
 * A new coin created on a launchpad in this transaction: the launchpad's
 * program ran, a token mint was initialised, and the new coin's supply sits
 * with the launchpad's pool afterwards.
 */
export interface Launch {
  signature: string;
  slot: number;
  mint: string;
  creator: string;
  venue: Venue;
  /** Coins the creator holds when the launch transaction ends: their own first buy. */
  devCoins: number;
}

export function launchOf(tx: RawTx): Launch | null {
  const logs = tx.logMessages ?? [];
  if (!logs.some((l) => /Instruction: InitializeMint/.test(l))) return null;
  const launchpad = logs
    .map((l) => /^Program (\w{32,44}) invoke/.exec(l)?.[1])
    .find((id): id is string => !!id && LAUNCHPAD_IDS.has(id));
  if (!launchpad) return null;
  const before = new Set((tx.preTokenBalances ?? []).map((b) => b.mint));
  const fresh = (tx.postTokenBalances ?? []).find((b) => !(b.mint in QUOTES) && !before.has(b.mint) && b.owner !== tx.accountKeys[0]);
  if (!fresh) return null;
  /* The creator's first buy usually shares the launch transaction, where the
     pool's account is brand new and cannot be read as a trade (it looks like
     the pool received coins). What the creator ends up holding is the buy. */
  const creator = tx.accountKeys[0];
  let devCoins = 0;
  for (const b of tx.postTokenBalances ?? []) if (b.mint === fresh.mint && b.owner === creator) devCoins += Number(b.uiTokenAmount.amount) / 10 ** b.uiTokenAmount.decimals;
  return { signature: tx.signature, slot: tx.slot, mint: fresh.mint, creator, venue: VENUE_OF[launchpad], devCoins };
}
