import { decode58, encode58, findPda } from "./address.ts";

/**
 * PumpSwap: where a Pump.fun token trades after it graduates.
 *
 * WHY NOT THE POOL'S BALANCE RATIO. Measured on BAG, 2 Dec 2026: every real
 * trade executed about 17% away from SOL-in-pool / tokens-in-pool, while the
 * price of each actual trade matched DexScreener and Jupiter. So the price
 * here is what the last trade paid: how much SOL moved in or out of the pool
 * against how many tokens moved the other way, in the same slot.
 */
export const AMM_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
export const WSOL = "So11111111111111111111111111111111111111112";

/** The pool a graduating token lands in, from its mint alone. */
export function poolFor(mint: string): string {
  const m = decode58(mint);
  const authority = findPda([Buffer.from("pool-authority"), m], PUMP_PROGRAM);
  return findPda([Buffer.from("pool"), new Uint8Array(2), decode58(authority), m, decode58(WSOL)], AMM_PROGRAM);
}

/** Pool account: base mint at 43, quote mint at 75, their vaults at 139 and 171. */
export function decodePool(data: Uint8Array): { baseMint: string; quoteMint: string; baseVault: string; quoteVault: string } | null {
  if (data.length < 203) return null;
  const key = (o: number) => encode58(data.subarray(o, o + 32));
  return { baseMint: key(43), quoteMint: key(75), baseVault: key(139), quoteVault: key(171) };
}

/** An SPL token account's raw amount, at offset 64. */
export function tokenAmount(data: Uint8Array): bigint | null {
  if (data.length < 72) return null;
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(64, true);
}

export interface Trade {
  priceSol: number;
  slot: number;
  side: "buy" | "sell";
  /** SOL that moved, so a chart can size volume. */
  sol: number;
}

/**
 * Turns two vaults' balances into trades.
 *
 * Solana sends each vault's new balance separately. A swap changes BOTH in
 * the same slot, so a price is only computed once both vaults have reported
 * that slot; until then the half-seen slot waits. Several trades in one slot
 * arrive as one change and give that slot's average price, which is what the
 * chain itself can tell apart at this level.
 *
 * cipher: per-slot, not per-trade. Per-trade needs the transactions themselves
 * (Part 3b, the open token).
 */
export class PoolTracker {
  private base: { amount: bigint; slot: number } | null = null;
  private quote: { amount: bigint; slot: number } | null = null;
  private settled: { base: bigint; quote: bigint; slot: number } | null = null;
  private readonly baseDecimals: number;
  constructor(baseDecimals = 6) {
    this.baseDecimals = baseDecimals;
  }

  /** SOL in the pool after the last settled slot, or null before the first read. */
  quoteSol(): number | null {
    return this.settled ? Number(this.settled.quote) / 1e9 : null;
  }

  /** The balances read when watching starts: the line later trades are measured from. */
  start(base: bigint, quote: bigint, slot: number): void {
    /* Watching starts before this read returns; a live update may already be newer. */
    if (this.settled && this.settled.slot >= slot) return;
    this.base = { amount: base, slot };
    this.quote = { amount: quote, slot };
    this.settled = { base, quote, slot };
  }

  update(which: "base" | "quote", amount: bigint, slot: number): Trade | null {
    const cur = which === "base" ? this.base : this.quote;
    if (cur && slot < cur.slot) return null; // late, older news
    if (which === "base") this.base = { amount, slot };
    else this.quote = { amount, slot };
    if (!this.base || !this.quote || this.base.slot !== this.quote.slot) return null;
    const prev = this.settled;
    this.settled = { base: this.base.amount, quote: this.quote.amount, slot };
    if (!prev || prev.slot >= slot) return null;

    const dBase = this.base.amount - prev.base;
    const dQuote = this.quote.amount - prev.quote;
    /* A trade moves the two vaults in opposite directions. Same direction is
       liquidity being added or removed: a new baseline, not a price. */
    if (dBase === 0n || dQuote === 0n || (dBase > 0n) === (dQuote > 0n)) return null;
    const tokens = Math.abs(Number(dBase)) / 10 ** this.baseDecimals;
    const sol = Math.abs(Number(dQuote)) / 1e9;
    return { priceSol: sol / tokens, slot, side: dQuote > 0n ? "buy" : "sell", sol };
  }
}
