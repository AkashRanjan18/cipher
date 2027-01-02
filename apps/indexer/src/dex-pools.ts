import type { Watcher } from "./helius.ts";
import { readMany } from "./helius.ts";
import { tokenAmount } from "./pumpswap.ts";
import { coinPrice, concentratedSwap, decodePool, KIND_OF_TYPE, reservesPriceAinB, type Kind, type PoolState } from "./dex.ts";

/**
 * Live prices for coins that trade on Orca, Raydium or Meteora rather than
 * Pump.fun: each coin's deepest pool, read on every swap (src/dex.ts).
 *
 * WHICH POOL. Jupiter's free pool list (datapi.jup.ag/v1/pools) names every
 * pool a coin trades in, with its kind, its quote coin and its liquidity.
 * The deepest one we can read, against SOL, USDC or USDT, is the one the
 * price comes from. Finding it costs no Helius credits.
 *
 * WHAT IS WATCHED. A concentrated pool (Orca, Raydium CLMM, Meteora DLMM)
 * stores its price in its own account: one subscription. A constant-product
 * pool (Raydium AMM v4, CPMM) keeps its price in two vault balances: two
 * subscriptions, the pool account read once for the vaults, the decimals
 * and what is owed out of them.
 *
 * A PRICE IN DOLLARS OR IN SOL, never converted early: a USDC pool's price
 * is a dollar figure and stays one; turning it into SOL here and back into
 * dollars later would drift with SOL between the two moments.
 */

const POOLS = "https://datapi.jup.ag/v1/pools";
export const SOL = "So11111111111111111111111111111111111111112";
const USD_QUOTES: Record<string, number> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6, // USDC
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6, // USDT
};
const QUOTE_DECIMALS: Record<string, number> = { [SOL]: 9, ...USD_QUOTES };

/**
 * A ceiling on pools watched at once. Each busy pool streams an update most
 * slots, and Helius meters the stream by the byte; this bounds the bill.
 * cipher: 200 at ~2-4M credits a month on the Developer plan; raise with the plan.
 */
export const MAX_DEX_POOLS = 200;

export interface DexPrice {
  mint: string;
  pool: string;
  kind: Kind;
  /** Exactly one of these is set, by the pool's quote coin. */
  priceSol: number | null;
  priceUsd: number | null;
  slot: number;
  /** The swap that moved it, in the QUOTE coin (SOL, or dollars for USDC/USDT). Absent on the first read. */
  trade?: { side: "buy" | "sell"; quoteAmount: number };
}

interface Found {
  pool: string;
  kind: Kind;
  quote: string;
  baseDecimals: number;
}

interface Watched {
  mint: string;
  found: Found;
  state: PoolState;
  /** Constant-product only: the last balance of each vault. */
  a: bigint | null;
  b: bigint | null;
  /** The slot each vault balance was last seen at. */
  slotA: number;
  slotB: number;
  /** Constant-product only: the balances at the last price, to measure the next swap from. */
  settledA: bigint | null;
  settledB: bigint | null;
  price: DexPrice | null;
}

/** Jupiter's pool list for these coins -> the deepest readable pool of each. Pure, so it is tested. */
/*
 * THE BUSIEST POOL, NOT THE DEEPEST (2 Jan 2027). The deepest pool is often
 * a quiet one: TRUMP's deepest showed 3 trades in 45 seconds while Jupiter
 * counted about 25 across its pools, so the row sat still. So the pool with
 * the most 24h volume is followed — but only among pools holding at least
 * MIN_DEPTH_SHARE of the deepest one's liquidity, because a thin pool is
 * cheap to push around and would then set the price on screen.
 */
export const MIN_DEPTH_SHARE = 0.1;

export function choosePools(pools: any[], mints: string[]): Map<string, Found> {
  const want = new Set(mints);
  const readable = new Map<string, { f: Found; liq: number; vol: number }[]>();
  for (const p of pools ?? []) {
    const mint = p?.baseAsset?.id;
    const kind = KIND_OF_TYPE[p?.type];
    if (!want.has(mint) || !kind || !(p.quoteAsset in QUOTE_DECIMALS)) continue;
    const list = readable.get(mint) ?? [];
    list.push({
      f: { pool: p.id, kind, quote: p.quoteAsset, baseDecimals: Number(p.baseAsset.decimals) },
      liq: Number(p.liquidity) || 0,
      vol: Number(p.volume24h) || 0,
    });
    readable.set(mint, list);
  }
  const out = new Map<string, Found>();
  for (const [mint, list] of readable) {
    const deepest = Math.max(...list.map((x) => x.liq));
    const deepEnough = list.filter((x) => x.liq >= deepest * MIN_DEPTH_SHARE);
    deepEnough.sort((a, b) => b.vol - a.vol || b.liq - a.liq);
    out.set(mint, deepEnough[0].f);
  }
  return out;
}

export class DexPools {
  private byMint = new Map<string, Watched>();
  /** account -> what it is to us */
  private byAccount = new Map<string, { w: Watched; role: "pool" | "a" | "b" }>();
  private readonly watcher: Watcher;
  private readonly key: string;

  constructor(watcher: Watcher, apiKey: string) {
    this.watcher = watcher;
    this.key = apiKey;
  }

  /**
   * Start following these coins. Returns the ones now followed. One Jupiter
   * request per 50 coins to find the pools, then one Helius read for every
   * pool and one for every constant-product vault.
   */
  async addMany(mints: string[]): Promise<Set<string>> {
    const on = new Set(mints.filter((m) => this.byMint.has(m)));
    const todo = mints.filter((m) => !on.has(m)).slice(0, Math.max(0, MAX_DEX_POOLS - this.byMint.size));
    if (todo.length === 0) return on;

    const listed: any[] = [];
    for (let i = 0; i < todo.length; i += 50) {
      const res = await fetch(`${POOLS}?assetIds=${todo.slice(i, i + 50).join(",")}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`jupiter pools ${res.status}`);
      listed.push(...(((await res.json()) as { pools?: any[] }).pools ?? []));
    }
    const chosen = choosePools(listed, todo);
    if (chosen.size === 0) return on;

    const entries = [...chosen];
    const accounts = await readMany(this.key, entries.map(([, f]) => f.pool));
    const needVaults: Watched[] = [];
    entries.forEach(([mint, f], i) => {
      const acc = accounts[i];
      if (!acc || this.byMint.has(mint)) return;
      const state = decodePool(f.kind, acc.data, { [mint]: f.baseDecimals, [f.quote]: QUOTE_DECIMALS[f.quote] });
      /* The pool must be this coin against this quote, whichever way round. */
      if (!state || coinPrice(state, 1, mint, f.quote) === null) return;
      const w: Watched = { mint, found: f, state, a: null, b: null, slotA: 0, slotB: 0, settledA: null, settledB: null, price: null };
      this.byMint.set(mint, w);
      on.add(mint);
      if (state.priceAinB !== null) {
        this.byAccount.set(f.pool, { w, role: "pool" });
        this.watcher.watch(f.pool);
        this.setPrice(w, state.priceAinB, acc.slot);
        /*
         * METEORA DLMM ALSO WATCHES ITS RESERVES (2 Jan 2027). Its price is
         * the active bin's, fixed until a swap crosses into the next bin, so
         * most trades leave the pool account's price untouched and were never
         * seen: TRUMP showed no movement for 40 seconds while 166 trades went
         * through it in five minutes. Every swap does move both reserves, in
         * opposite directions, and that is measured the same way as a
         * constant-product pool's vaults (vaultSwap). The price stays the bin's.
         */
        if (f.kind === "dlmm") {
          this.byAccount.set(state.vaultA, { w, role: "a" });
          this.byAccount.set(state.vaultB, { w, role: "b" });
          this.watcher.watch(state.vaultA);
          this.watcher.watch(state.vaultB);
          needVaults.push(w);
        }
      } else {
        this.byAccount.set(state.vaultA, { w, role: "a" });
        this.byAccount.set(state.vaultB, { w, role: "b" });
        this.watcher.watch(state.vaultA);
        this.watcher.watch(state.vaultB);
        needVaults.push(w);
      }
    });

    if (needVaults.length) {
      const v = await readMany(this.key, needVaults.flatMap((w) => [w.state.vaultA, w.state.vaultB]));
      needVaults.forEach((w, i) => {
        const a = v[2 * i], b = v[2 * i + 1];
        w.a = a ? tokenAmount(a.data) : null;
        w.b = b ? tokenAmount(b.data) : null;
        w.slotA = w.slotB = Math.min(a?.slot ?? 0, b?.slot ?? 0);
        w.settledA = w.a;
        w.settledB = w.b;
        if (w.a !== null && w.b !== null && w.state.priceAinB === null) this.setPrice(w, reservesPriceAinB(w.state, w.a, w.b), Math.min(a!.slot, b!.slot));
      });
    }
    return on;
  }

  private setPrice(w: Watched, priceAinB: number | null, slot: number, trade?: DexPrice["trade"]): DexPrice | null {
    const p = coinPrice(w.state, priceAinB, w.mint, w.found.quote);
    if (p === null) return null;
    if (w.price && slot < w.price.slot) return null;
    const usdQuote = w.found.quote in USD_QUOTES;
    w.price = { mint: w.mint, pool: w.found.pool, kind: w.found.kind, priceSol: usdQuote ? null : p, priceUsd: usdQuote ? p : null, slot };
    if (trade) w.price.trade = trade;
    return w.price;
  }

  /** Every Helius update goes through here; anything not ours is ignored. */
  onAccount(account: string, data: Uint8Array, slot: number): DexPrice | null {
    const hit = this.byAccount.get(account);
    if (!hit) return null;
    const w = hit.w;
    if (hit.role === "pool") {
      const s = decodePool(w.found.kind, data, { [w.mint]: w.found.baseDecimals, [w.found.quote]: QUOTE_DECIMALS[w.found.quote] });
      if (!s) return null;
      const before = w.price;
      /* Orca, Raydium CLMM and DAMM v2 carry enough to size the swap; DLMM's trades come from its reserves. */
      const swap = concentratedSwap(w.state, s, w.mint, w.found.quote) ?? undefined;
      w.state = s;
      const p = this.setPrice(w, s.priceAinB, slot, swap);
      /* An account rewrite that did not move the price (fees, rewards) is not news. */
      if (!p || (before && before.priceSol === p.priceSol && before.priceUsd === p.priceUsd)) return null;
      return p;
    }
    const amount = tokenAmount(data);
    if (amount === null) return null;
    if (hit.role === "a") (w.a = amount), (w.slotA = slot);
    else (w.b = amount), (w.slotB = slot);
    /* A swap moves both vaults in one slot, as two updates; the first alone
       is half a swap and would print a spike. Only once both carry the slot. */
    if (w.a === null || w.b === null || w.slotA !== w.slotB) return null;
    const trade = this.vaultSwap(w);
    w.settledA = w.a;
    w.settledB = w.b;
    /* A pool that prices itself (DLMM) keeps its own price; the reserves add only the trade. */
    if (w.state.priceAinB !== null) return trade ? this.setPrice(w, w.state.priceAinB, slot, trade) : null;
    return this.setPrice(w, reservesPriceAinB(w.state, w.a, w.b), slot, trade);
  }

  /**
   * A constant-product swap is the vaults moving in OPPOSITE directions:
   * quote in and coin out is a buy. Both moving the same way is liquidity
   * being added or removed, not a trade.
   */
  private vaultSwap(w: Watched): DexPrice["trade"] {
    if (w.settledA === null || w.settledB === null || w.a === null || w.b === null) return undefined;
    const dA = w.a - w.settledA, dB = w.b - w.settledB;
    if (dA === 0n || dB === 0n || (dA > 0n) === (dB > 0n)) return undefined;
    const quoteIsB = w.state.mintB === w.found.quote;
    const dQuote = quoteIsB ? dB : dA;
    const dec = quoteIsB ? w.state.decB : w.state.decA;
    if (dec === null) return undefined;
    const quoteAmount = Math.abs(Number(dQuote)) / 10 ** dec;
    return { side: dQuote > 0n ? "buy" : "sell", quoteAmount };
  }

  has(mint: string): boolean {
    return this.byMint.has(mint);
  }

  get(mint: string): DexPrice | null {
    return this.byMint.get(mint)?.price ?? null;
  }

  remove(mint: string): void {
    const w = this.byMint.get(mint);
    if (!w) return;
    this.byMint.delete(mint);
    for (const acc of [w.found.pool, w.state.vaultA, w.state.vaultB]) {
      if (this.byAccount.get(acc)?.w === w) {
        this.byAccount.delete(acc);
        this.watcher.unwatch(acc);
      }
    }
  }

  mints(): string[] {
    return [...this.byMint.keys()];
  }

  get size(): number {
    return this.byMint.size;
  }
}
