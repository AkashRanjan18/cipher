/**
 * Reading a price straight out of a pool account, for the exchanges that
 * are not Pump.fun: Orca, Raydium (three kinds) and Meteora.
 *
 * Two families, because the exchanges are two different machines:
 *
 *   CONCENTRATED (Orca Whirlpool, Raydium CLMM, Meteora DLMM). The pool
 *   account itself stores the current price: a square root (Orca, Raydium)
 *   or the active price bin (Meteora). Every swap rewrites the account, so
 *   one subscription is the whole feed.
 *
 *   CONSTANT PRODUCT (Raydium AMM v4, Raydium CPMM). The price is the ratio
 *   of the two vaults' balances. The pool account names the vaults; the
 *   vaults are what swaps change, so they are what is watched, as PumpSwap.
 *
 * Every offset here was checked against Jupiter's price for live pools of
 * each kind on 2 Jan 2027 (test/dex.test.ts holds those accounts as
 * fixtures). A layout that fails to decode returns null and the coin keeps
 * Jupiter's price; it never shows a number it could not read.
 *
 * Pure: bytes in, numbers out.
 */

export const PROGRAMS = {
  whirlpool: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  clmm: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  dlmm: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  ammV4: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  cpmm: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  dammV2: "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  pumpAmm: "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
} as const;
export type Kind = keyof typeof PROGRAMS;

/** Jupiter's pool "type" -> our reader. Anything else stays on Jupiter's price. */
export const KIND_OF_TYPE: Record<string, Kind> = {
  orca: "whirlpool",
  "orca-whirlpool": "whirlpool",
  "raydium-clmm": "clmm",
  "meteora-dlmm": "dlmm",
  raydium: "ammV4",
  "raydium-cp-swaps": "cpmm",
  "meteora-damm-v2": "dammV2",
  /* PumpSwap pools quoted in SOL are read by pool-prices.ts first; this
     catches the rest, the USDC ones (PUMP itself trades there). */
  "pumpfun-amm": "pumpAmm",
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}

const key = (d: Uint8Array, at: number) => base58(d.subarray(at, at + 32));
const u8 = (d: Uint8Array, at: number) => d[at];
const u64 = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset + at, 8).getBigUint64(0, true);
const i32 = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset + at, 4).getInt32(0, true);
const u16 = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset + at, 2).getUint16(0, true);
const u128 = (d: Uint8Array, at: number) => u64(d, at) | (u64(d, at + 8) << 64n);

/** (sqrtPriceX64 / 2^64)^2 as a float, without losing the small end. */
function sqrtX64ToRatio(sqrt: bigint): number {
  const s = Number(sqrt) / 2 ** 64;
  return s * s;
}

/**
 * What a pool account says, in the pool's own orientation: how much of
 * mint B one unit of mint A costs, both in whole tokens.
 */
export interface PoolState {
  kind: Kind;
  mintA: string;
  mintB: string;
  /** Price of one A in B. Null for the constant-product kinds, whose price is in the vaults. */
  priceAinB: number | null;
  /** The vaults, for the constant-product kinds (and for reference on the others). */
  vaultA: string;
  vaultB: string;
  decA: number | null;
  decB: number | null;
  /** Amounts to subtract from each vault before the ratio (fees or PnL owed out of it). */
  owedA: bigint;
  owedB: bigint;
  /** Concentrated pools only: the raw square-root price (x 2^64) and the active liquidity. */
  sqrtX64?: bigint;
  liquidity?: bigint;
}

/**
 * The decimals are needed where the account does not carry them (Orca and
 * Meteora store only the mints). Pass null when unknown: the price is then null.
 */
export function decodePool(kind: Kind, d: Uint8Array, decimals: Record<string, number> = {}): PoolState | null {
  try {
    switch (kind) {
      case "whirlpool": {
        if (d.length < 245) return null;
        const mintA = key(d, 101), vaultA = key(d, 133), mintB = key(d, 181), vaultB = key(d, 213);
        const decA = decimals[mintA] ?? null, decB = decimals[mintB] ?? null;
        const sqrtX64 = u128(d, 65);
        const raw = sqrtX64ToRatio(sqrtX64);
        const priceAinB = decA === null || decB === null ? null : raw * 10 ** (decA - decB);
        return { kind, mintA, mintB, priceAinB, vaultA, vaultB, decA, decB, owedA: 0n, owedB: 0n, sqrtX64, liquidity: u128(d, 49) };
      }
      case "clmm": {
        if (d.length < 273) return null;
        const mintA = key(d, 73), mintB = key(d, 105), vaultA = key(d, 137), vaultB = key(d, 169);
        const decA = u8(d, 233), decB = u8(d, 234);
        const sqrtX64 = u128(d, 253);
        const priceAinB = sqrtX64ToRatio(sqrtX64) * 10 ** (decA - decB);
        return { kind, mintA, mintB, priceAinB, vaultA, vaultB, decA, decB, owedA: 0n, owedB: 0n, sqrtX64, liquidity: u128(d, 237) };
      }
      case "dlmm": {
        if (d.length < 216) return null;
        const activeId = i32(d, 76), binStep = u16(d, 80);
        const mintA = key(d, 88), mintB = key(d, 120), vaultA = key(d, 152), vaultB = key(d, 184);
        const decA = decimals[mintA] ?? null, decB = decimals[mintB] ?? null;
        const raw = (1 + binStep / 10_000) ** activeId;
        const priceAinB = decA === null || decB === null ? null : raw * 10 ** (decA - decB);
        return { kind, mintA, mintB, priceAinB, vaultA, vaultB, decA, decB, owedA: 0n, owedB: 0n };
      }
      case "dammV2": {
        /* Meteora DAMM v2, where most launchpad coins graduate (2 Jan 2027).
           Offsets found on two live pools (MET/USDC, a SOL pair) and checked
           against Jupiter's price to 0.2%: mints @168/@200, vaults @232/@264,
           liquidity @360, sqrt price @456. Its liquidity carries 64 more
           fractional bits than Orca's, so it is shifted to Orca's scale for
           concentratedSwap. Decimals are not stored. */
        if (d.length < 472) return null;
        const mintA = key(d, 168), mintB = key(d, 200), vaultA = key(d, 232), vaultB = key(d, 264);
        const decA = decimals[mintA] ?? null, decB = decimals[mintB] ?? null;
        const sqrtX64 = u128(d, 456);
        const priceAinB = decA === null || decB === null ? null : sqrtX64ToRatio(sqrtX64) * 10 ** (decA - decB);
        return { kind, mintA, mintB, priceAinB, vaultA, vaultB, decA, decB, owedA: 0n, owedB: 0n, sqrtX64, liquidity: u128(d, 360) >> 64n };
      }
      case "pumpAmm": {
        /* The same layout pumpswap.ts reads: base @43, quote @75, vaults
           @139/@171. Constant product on the vault balances; no decimals stored. */
        if (d.length < 203) return null;
        const mintA = key(d, 43), mintB = key(d, 75);
        return {
          kind,
          mintA,
          mintB,
          priceAinB: null,
          vaultA: key(d, 139),
          vaultB: key(d, 171),
          decA: decimals[mintA] ?? null,
          decB: decimals[mintB] ?? null,
          owedA: 0n,
          owedB: 0n,
        };
      }
      case "ammV4": {
        if (d.length < 464) return null;
        const decA = Number(u64(d, 32)), decB = Number(u64(d, 40));
        return {
          kind,
          mintA: key(d, 400),
          mintB: key(d, 432),
          priceAinB: null,
          vaultA: key(d, 336),
          vaultB: key(d, 368),
          decA,
          decB,
          /* need_take_pnl_coin / need_take_pnl_pc: owed out of the vaults. */
          owedA: u64(d, 192),
          owedB: u64(d, 200),
        };
      }
      case "cpmm": {
        if (d.length < 373) return null;
        return {
          kind,
          mintA: key(d, 168),
          mintB: key(d, 200),
          priceAinB: null,
          vaultA: key(d, 72),
          vaultB: key(d, 104),
          decA: u8(d, 331),
          decB: u8(d, 332),
          /* protocol + fund fees sit in the vaults but belong to nobody trading. */
          owedA: u64(d, 341) + u64(d, 357),
          owedB: u64(d, 349) + u64(d, 365),
        };
      }
    }
  } catch {
    return null;
  }
}

/** A constant-product pool's price from its two vault balances. */
export function reservesPriceAinB(s: PoolState, vaultA: bigint, vaultB: bigint): number | null {
  if (s.decA === null || s.decB === null) return null;
  const a = vaultA - s.owedA, b = vaultB - s.owedB;
  if (a <= 0n || b <= 0n) return null;
  return Number(b) / 10 ** s.decB / (Number(a) / 10 ** s.decA);
}

/**
 * The coin's price in the quote coin, whichever way round the pool has them.
 * Null when the pool is not coin/quote at all.
 */
export function coinPrice(s: PoolState, priceAinB: number | null, coin: string, quote: string): number | null {
  if (priceAinB === null || !Number.isFinite(priceAinB) || priceAinB <= 0) return null;
  if (s.mintA === coin && s.mintB === quote) return priceAinB;
  if (s.mintB === coin && s.mintA === quote) return 1 / priceAinB;
  return null;
}

/**
 * One swap on a concentrated pool, from the pool account before and after.
 *
 * Inside one tick range the pool is a curve with constant liquidity L, and
 * a move of the square-root price from s0 to s1 moves exactly
 *     token B:  L x |s1 - s0|            (s in units of 2^64)
 *     token A:  L x |1/s1 - 1/s0|
 * A swap that crosses a tick changes L part-way; the L after the swap is
 * used, so such a swap is measured approximately. Every Jupiter read
 * replaces these figures with its own (web lib/beads/live-flow.ts).
 *
 * Returns the amount of the QUOTE coin that changed hands, in whole units,
 * and which way the coin went. Null when nothing was traded (a liquidity
 * change moves L, not the price).
 */
export function concentratedSwap(
  before: PoolState,
  after: PoolState,
  coin: string,
  quote: string,
): { side: "buy" | "sell"; quoteAmount: number } | null {
  const s0 = before.sqrtX64, s1 = after.sqrtX64, L = after.liquidity;
  if (s0 === undefined || s1 === undefined || L === undefined || s0 === s1 || s0 === 0n || s1 === 0n) return null;
  if (after.decA === null || after.decB === null) return null;
  const Q = 2n ** 64n;
  const d = s1 > s0 ? s1 - s0 : s0 - s1;
  const rawB = (L * d) / Q;
  const rawA = (L * d * Q) / (s0 * s1);
  const coinIsA = after.mintA === coin && after.mintB === quote;
  const coinIsB = after.mintB === coin && after.mintA === quote;
  if (!coinIsA && !coinIsB) return null;
  /* The price of A in B rises with s. The coin is bought when its own price rises. */
  const aUp = s1 > s0;
  const side: "buy" | "sell" = coinIsA === aUp ? "buy" : "sell";
  const quoteAmount = coinIsA ? Number(rawB) / 10 ** after.decB : Number(rawA) / 10 ** after.decA;
  return Number.isFinite(quoteAmount) && quoteAmount > 0 ? { side, quoteAmount } : null;
}
