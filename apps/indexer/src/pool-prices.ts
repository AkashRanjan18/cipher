import type { Watcher } from "./helius.ts";
import { rpc } from "./helius.ts";
import { poolFor, decodePool, tokenAmount, PoolTracker, WSOL, type Trade } from "./pumpswap.ts";

/**
 * Live prices for graduated tokens: each token's PumpSwap pool, priced from
 * its real trades as they land.
 *
 * Separate from live-prices.ts (the curves) because the two markets are
 * different machines: a curve is one account whose numbers ARE the price; a
 * pool is two vaults whose CHANGES are the price.
 */
export interface PoolPrice {
  mint: string;
  pool: string;
  priceSol: number;
  slot: number;
  at: number;
  trades: number;
  last: Trade | null;
}

interface Watched {
  mint: string;
  pool: string;
  baseVault: string;
  quoteVault: string;
  tracker: PoolTracker;
  price: PoolPrice | null;
}

export class PoolPrices {
  private byMint = new Map<string, Watched>();
  private byVault = new Map<string, { w: Watched; which: "base" | "quote" }>();
  private readonly watcher: Watcher;
  private readonly key: string;
  constructor(watcher: Watcher, apiKey: string) {
    this.watcher = watcher;
    this.key = apiKey;
  }

  /**
   * Start pricing a graduated token. Two reads (2 credits): the pool, to
   * learn its vaults, then both vaults, to have a starting line.
   * Returns false when the token has no SOL pool on PumpSwap.
   */
  async add(mint: string, pool = poolFor(mint)): Promise<boolean> {
    if (this.byMint.has(mint)) return true;
    const got = await rpc(this.key, "getMultipleAccounts", [[pool], { encoding: "base64", commitment: "processed" }]);
    const acc = got.value?.[0];
    const p = acc ? decodePool(Buffer.from(acc.data[0], "base64")) : null;
    /* The formula gives the pool's address even before it exists; a token
       that never graduated, or a pool for some other pair, is refused. */
    if (!p || p.baseMint !== mint || p.quoteMint !== WSOL) return false;

    const w: Watched = { mint, pool, baseVault: p.baseVault, quoteVault: p.quoteVault, tracker: new PoolTracker(), price: null };
    this.byMint.set(mint, w);
    this.byVault.set(p.baseVault, { w, which: "base" });
    this.byVault.set(p.quoteVault, { w, which: "quote" });
    this.watcher.watch(p.baseVault);
    this.watcher.watch(p.quoteVault);

    const v = await rpc(this.key, "getMultipleAccounts", [[p.baseVault, p.quoteVault], { encoding: "base64", commitment: "processed" }]);
    const base = v.value?.[0] ? tokenAmount(Buffer.from(v.value[0].data[0], "base64")) : null;
    const quote = v.value?.[1] ? tokenAmount(Buffer.from(v.value[1].data[0], "base64")) : null;
    if (base !== null && quote !== null) w.tracker.start(base, quote, v.context.slot);
    return true;
  }

  /** Feed every Helius update through here; anything not a watched vault is ignored. */
  onAccount(account: string, data: Uint8Array, slot: number): Trade | null {
    const hit = this.byVault.get(account);
    if (!hit) return null;
    const amount = tokenAmount(data);
    if (amount === null) return null;
    const trade = hit.w.tracker.update(hit.which, amount, slot);
    if (!trade) return null;
    const prev = hit.w.price;
    hit.w.price = { mint: hit.w.mint, pool: hit.w.pool, priceSol: trade.priceSol, slot, at: Date.now(), trades: (prev?.trades ?? 0) + 1, last: trade };
    return trade;
  }

  remove(mint: string): void {
    const w = this.byMint.get(mint);
    if (!w) return;
    this.byMint.delete(mint);
    this.byVault.delete(w.baseVault);
    this.byVault.delete(w.quoteVault);
    this.watcher.unwatch(w.baseVault);
    this.watcher.unwatch(w.quoteVault);
  }

  get(mint: string): PoolPrice | null {
    return this.byMint.get(mint)?.price ?? null;
  }

  all(): PoolPrice[] {
    return [...this.byMint.values()].flatMap((w) => (w.price ? [w.price] : []));
  }

  get size(): number {
    return this.byMint.size;
  }
}
