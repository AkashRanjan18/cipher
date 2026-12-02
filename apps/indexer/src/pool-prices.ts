import type { Watcher } from "./helius.ts";
import { rpc, readMany } from "./helius.ts";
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

/**
 * A swap's price from one transaction: how much each vault changed, from
 * the balances Solana records before and after it.
 */
export function tradeFromTx(tx: any, baseVault: string, quoteVault: string): Omit<Trade, "slot"> | null {
  const meta = tx?.meta;
  if (!meta || meta.err) return null;
  const keys: string[] = [
    ...(tx.transaction?.message?.accountKeys ?? []).map((k: any) => (typeof k === "string" ? k : k.pubkey)),
    ...(meta.loadedAddresses?.writable ?? []),
    ...(meta.loadedAddresses?.readonly ?? []),
  ];
  const change = (vault: string) => {
    const i = keys.indexOf(vault);
    if (i < 0) return null;
    const pre = meta.preTokenBalances?.find((b: any) => b.accountIndex === i);
    const post = meta.postTokenBalances?.find((b: any) => b.accountIndex === i);
    if (!pre || !post) return null;
    return BigInt(post.uiTokenAmount.amount) - BigInt(pre.uiTokenAmount.amount);
  };
  const dBase = change(baseVault), dQuote = change(quoteVault);
  if (dBase === null || dQuote === null || dBase === 0n || dQuote === 0n || (dBase > 0n) === (dQuote > 0n)) return null;
  const sol = Math.abs(Number(dQuote)) / 1e9;
  return { priceSol: sol / (Math.abs(Number(dBase)) / 1e6), side: dQuote > 0n ? "buy" : "sell", sol };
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
    await this.seed(w).catch(() => {});
    return true;
  }

  /**
   * add() for many tokens in TWO reads: every pool at once, then every vault
   * at once. The last-trade seed for each is queued behind all urgent reads,
   * so it never delays a live price. Returns the mints now followed.
   */
  async addMany(mints: string[]): Promise<Set<string>> {
    const on = new Set(mints.filter((m) => this.byMint.has(m)));
    const todo = mints.filter((m) => !on.has(m));
    if (todo.length === 0) return on;
    const pools = todo.map((m) => poolFor(m));
    const got = await readMany(this.key, pools);
    const fresh: Watched[] = [];
    todo.forEach((mint, i) => {
      const p = got[i] ? decodePool(got[i]!.data) : null;
      if (!p || p.baseMint !== mint || p.quoteMint !== WSOL || this.byMint.has(mint)) return;
      const w: Watched = { mint, pool: pools[i], baseVault: p.baseVault, quoteVault: p.quoteVault, tracker: new PoolTracker(), price: null };
      this.byMint.set(mint, w);
      this.byVault.set(p.baseVault, { w, which: "base" });
      this.byVault.set(p.quoteVault, { w, which: "quote" });
      this.watcher.watch(p.baseVault);
      this.watcher.watch(p.quoteVault);
      fresh.push(w);
      on.add(mint);
    });
    if (fresh.length === 0) return on;
    const v = await readMany(this.key, fresh.flatMap((w) => [w.baseVault, w.quoteVault]));
    fresh.forEach((w, i) => {
      const b = v[2 * i], q = v[2 * i + 1];
      const base = b ? tokenAmount(b.data) : null;
      const quote = q ? tokenAmount(q.data) : null;
      if (base !== null && quote !== null) w.tracker.start(base, quote, b!.slot);
    });
    for (const w of fresh) void this.seed(w, true).catch(() => {});
    return on;
  }

  /**
   * The price before the next trade: the last trade's, read from the chain.
   * Without it a quiet token would show nothing (or someone else's estimate)
   * until somebody trades it. Costs one read for the list of recent
   * transactions and one per transaction opened, usually the first.
   */
  private async seed(w: Watched, low = false): Promise<void> {
    const sigs = await rpc<{ signature: string; err: unknown; slot: number }[]>(
      this.key, "getSignaturesForAddress", [w.pool, { limit: 5, commitment: "confirmed" }], low);
    for (const s of sigs) {
      if (s.err || w.price) continue;
      const tx = await rpc(this.key, "getTransaction", [s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }], low);
      const trade = tradeFromTx(tx, w.baseVault, w.quoteVault);
      if (!trade) continue;
      /* A live trade may have landed while this was being read; it wins. */
      if (w.price) return;
      w.price = { mint: w.mint, pool: w.pool, priceSol: trade.priceSol, slot: tx.slot, at: Date.now(), trades: 0, last: { ...trade, slot: tx.slot } };
      return;
    }
  }

  /** Feed every Helius update through here; anything not a watched vault is ignored. */
  onAccount(account: string, data: Uint8Array, slot: number): PoolPrice | null {
    const hit = this.byVault.get(account);
    if (!hit) return null;
    const amount = tokenAmount(data);
    if (amount === null) return null;
    const trade = hit.w.tracker.update(hit.which, amount, slot);
    if (!trade) return null;
    const prev = hit.w.price;
    hit.w.price = { mint: hit.w.mint, pool: hit.w.pool, priceSol: trade.priceSol, slot, at: Date.now(), trades: (prev?.trades ?? 0) + 1, last: trade };
    return hit.w.price;
  }

  has(mint: string): boolean {
    return this.byMint.has(mint);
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
