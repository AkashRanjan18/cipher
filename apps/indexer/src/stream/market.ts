import type { Launch, Swap } from "./swaps.ts";
import { QUOTES } from "./programs.ts";
import type { Venue } from "./programs.ts";

/**
 * EVERY COIN'S LIVE NUMBERS, FROM EVERY TRADE (3 Jan 2027).
 *
 * Pure apart from the clock it is handed. The stream feeds it swaps and
 * launches; screens read a coin's figures out of it. Nothing here asks the
 * network anything.
 *
 * Volumes are kept in minute buckets for the last hour and hour buckets for
 * the last day, so 5m / 1h / 6h / 24h are sums, not replays. A coin with no
 * trade for a day is forgotten; MAX_COINS bounds memory whatever happens.
 *
 * Price is the last trade's own price (quote paid / coins received). It
 * carries that pool's fee, well under 1%, which is also what the trader
 * actually paid. Trades worth less than DUST are counted but never set the
 * price: a $0.001 swap can print any number.
 *
 * Amounts are in SOL or in dollars as the pool's quote was; `usd` converts
 * at the rate the caller passes, so one coin traded in both sums correctly.
 *
 * cipher: holders are not counted here (they need balances, not trades).
 * The upgrade is a balance map per coin fed by the same stream's token
 * balances, corrected now and then by a getTokenLargestAccounts call.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MAX_COINS = 60_000;
const FORGET_MS = 24 * HOUR;
/** Below this, in dollars, a trade is counted but does not set the price. */
const DUST_USD = 0.5;
/** A wallet buying within this many slots of the launch is a sniper. */
const SNIPE_SLOTS = 2;
const MAX_TRADERS = 5_000;
const NEW_KEPT = 200;

interface Bucket {
  at: number; // start of the bucket, ms
  buyUsd: number;
  sellUsd: number;
  buys: number;
  sells: number;
}

interface Pool {
  venue: Venue | null;
  quoteMint: string;
  quote: number; // pool's quote balance after its last trade, whole units
  slot: number;
}

interface Coin {
  mint: string;
  priceUsd: number;
  priceSol: number;
  slot: number;
  lastAt: number;
  minutes: Bucket[];
  hours: Bucket[];
  pools: Map<string, Pool>;
  traders: Set<string>;
  launch: (Launch & { at: number }) | null;
  snipers: Set<string>;
  /** Creator's net coins from trades seen since launch: bought minus sold. */
  devNet: number;
  firstSlot: number;
}

export interface CoinStats {
  mint: string;
  priceUsd: number;
  priceSol: number;
  slot: number;
  lastTradeAt: number;
  liquidityUsd: number;
  venue: Venue | null;
  volumeUsd: { m5: number; h1: number; h6: number; h24: number };
  buys: { m5: number; h1: number; h24: number };
  sells: { m5: number; h1: number; h24: number };
  traders: number;
  launch: { venue: Venue; creator: string; slot: number; at: number } | null;
  snipers: number;
  devNet: number | null;
}

function bucket(list: Bucket[], at: number, size: number, keep: number): Bucket {
  const start = at - (at % size);
  let b = list[list.length - 1];
  if (!b || b.at !== start) {
    b = { at: start, buyUsd: 0, sellUsd: 0, buys: 0, sells: 0 };
    list.push(b);
    while (list.length && list[0].at <= start - keep) list.shift();
  }
  return b;
}

function sum(list: Bucket[], since: number) {
  let buyUsd = 0, sellUsd = 0, buys = 0, sells = 0;
  for (const b of list) if (b.at >= since) (buyUsd += b.buyUsd), (sellUsd += b.sellUsd), (buys += b.buys), (sells += b.sells);
  return { usd: buyUsd + sellUsd, buys, sells };
}

export class Market {
  private coins = new Map<string, Coin>();
  private fresh: (Launch & { at: number })[] = [];
  swapsSeen = 0;

  get size(): number {
    return this.coins.size;
  }

  private coin(mint: string, now: number): Coin {
    let c = this.coins.get(mint);
    if (!c) {
      if (this.coins.size >= MAX_COINS) this.evict(now, true);
      c = { mint, priceUsd: 0, priceSol: 0, slot: 0, lastAt: now, minutes: [], hours: [], pools: new Map(), traders: new Set(), launch: null, snipers: new Set(), devNet: 0, firstSlot: 0 };
      this.coins.set(mint, c);
    }
    return c;
  }

  /** `solUsd` is SOL's dollar price now; without it SOL-quoted trades are skipped. */
  addSwap(s: Swap, solUsd: number | null, now: number): CoinStats | null {
    const q = QUOTES[s.quoteMint];
    if (!q) return null;
    const rate = q.usd ? 1 : solUsd;
    if (!rate) return null;
    this.swapsSeen++;
    const c = this.coin(s.mint, now);
    const usd = s.quoteAmount * rate;

    for (const [list, size, keep] of [[c.minutes, MINUTE, HOUR], [c.hours, HOUR, 24 * HOUR]] as const) {
      const b = bucket(list, now, size, keep);
      if (s.side === "buy") (b.buyUsd += usd), b.buys++;
      else (b.sellUsd += usd), b.sells++;
    }
    if (c.traders.size < MAX_TRADERS) c.traders.add(s.wallet);
    if (!c.firstSlot) c.firstSlot = s.slot;
    c.lastAt = now;

    c.pools.set(s.pool, { venue: s.venue, quoteMint: s.quoteMint, quote: s.poolQuote, slot: s.slot });

    if (c.launch) {
      if (s.wallet === c.launch.creator) c.devNet += s.side === "buy" ? s.coinAmount : -s.coinAmount;
      else if (s.side === "buy" && s.slot - c.launch.slot <= SNIPE_SLOTS) c.snipers.add(s.wallet);
    }

    /* Older slots never overwrite a newer price; dust never sets one. */
    if (usd >= DUST_USD && s.slot >= c.slot) {
      c.slot = s.slot;
      const unitUsd = s.price * rate;
      c.priceUsd = unitUsd;
      c.priceSol = solUsd ? unitUsd / solUsd : c.priceSol;
    }
    return this.stats(s.mint, solUsd);
  }

  addLaunch(l: Launch, now: number): void {
    const c = this.coin(l.mint, now);
    if (c.launch) return;
    c.launch = { ...l, at: now };
    c.devNet += l.devCoins;
    this.fresh.unshift(c.launch);
    if (this.fresh.length > NEW_KEPT) this.fresh.length = NEW_KEPT;
  }

  /** The newest launches from every launchpad, newest first. */
  newest(limit = 50): CoinStats[] {
    return this.fresh.slice(0, limit).map((l) => this.stats(l.mint, null)).filter((s): s is CoinStats => !!s);
  }

  stats(mint: string, solUsd: number | null, now = Date.now()): CoinStats | null {
    const c = this.coins.get(mint);
    if (!c) return null;
    let liquidityUsd = 0;
    let venue: Venue | null = null;
    let deepest = -1;
    for (const p of c.pools.values()) {
      const q = QUOTES[p.quoteMint];
      const rate = q?.usd ? 1 : solUsd ?? (c.priceSol ? c.priceUsd / c.priceSol : 0);
      /* Both sides of a pool are worth the same at its price: twice the quote side. */
      const usd = p.quote * rate * 2;
      liquidityUsd += usd;
      if (usd > deepest) (deepest = usd), (venue = p.venue);
    }
    const m5 = sum(c.minutes, now - 5 * MINUTE);
    const h1 = sum(c.minutes, now - HOUR);
    const h6 = sum(c.hours, now - 6 * HOUR);
    const h24 = sum(c.hours, now - 24 * HOUR);
    return {
      mint,
      priceUsd: c.priceUsd,
      priceSol: c.priceSol,
      slot: c.slot,
      lastTradeAt: c.lastAt,
      liquidityUsd,
      venue,
      volumeUsd: { m5: m5.usd, h1: h1.usd, h6: h6.usd, h24: h24.usd },
      buys: { m5: m5.buys, h1: h1.buys, h24: h24.buys },
      sells: { m5: m5.sells, h1: h1.sells, h24: h24.sells },
      traders: c.traders.size,
      launch: c.launch ? { venue: c.launch.venue, creator: c.launch.creator, slot: c.launch.slot, at: c.launch.at } : null,
      snipers: c.snipers.size,
      /* Only meaningful when the launch itself was seen. */
      devNet: c.launch ? c.devNet : null,
    };
  }

  /** Forget coins nobody has traded for a day; under pressure, the quietest tenth. */
  evict(now: number, pressure = false): number {
    let gone = 0;
    for (const [m, c] of this.coins) if (now - c.lastAt > FORGET_MS) this.coins.delete(m), gone++;
    if (pressure && this.coins.size >= MAX_COINS) {
      const quiet = [...this.coins.values()].sort((a, b) => a.lastAt - b.lastAt).slice(0, Math.ceil(MAX_COINS / 10));
      for (const c of quiet) this.coins.delete(c.mint), gone++;
    }
    return gone;
  }
}
