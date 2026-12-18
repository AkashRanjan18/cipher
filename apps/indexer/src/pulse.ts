/**
 * Beads' board, held by the relay: Axiom-style New Pairs, Final Stretch and
 * Migrated, served to every screen from one place.
 *
 * WHERE THE COINS COME FROM
 *   Jupiter's board (datapi.jup.ag/v1/pools/gems), the data behind Jupiter
 *   Pro's own Recent / About to Graduate / Graduated page, asked every few
 *   seconds with Axiom's default filters (read from axiom.trade/pulse,
 *   18 Dec 2026):
 *
 *     New Pairs      creator holds at most 20%
 *     Final Stretch  market cap at least $15K, at least 1 SOL of fees paid
 *     Migrated       market cap at least $20K, at least 2 SOL of fees paid
 *
 * WHY THE RELAY REMEMBERS. Jupiter's About to Graduate only covers about a
 * day. Axiom's Final Stretch on 18 Dec held Pasky (one day old) and Dot (seven
 * days old): coins that crossed $15K and then sat there. So every coin that
 * ever appears in Jupiter's Final Stretch is remembered for seven days and
 * re-read from Jupiter's pool data in batches of 50. While it still
 * passes the rule it stays in the column.
 *
 * FEES ARE A FLOOR. Jupiter's figure reads like a recent window, not a
 * lifetime: on 18 Dec 2026 Dot showed 0.69 SOL on Jupiter and about 2.5 on
 * Axiom, while day-old coins matched. The largest figure ever seen is
 * therefore a lower bound on what the coin has paid in its life, and a coin
 * that once passed Axiom's 1 SOL rule keeps passing it. The curve percentage of a Pump.fun coin
 * is read from its price (same formula as apps/web/lib/beads/curve.ts).
 *
 * The relay needs no key for any of this and no Helius credits: both reads
 * are Jupiter's public data. Kept in this file, apart from the price relay,
 * because a failure here must never touch prices.
 *
 * cipher: datapi.jup.ag is UNDOCUMENTED. If it breaks, the memory keeps the
 * Final Stretch going from the search alone, and screens fall back to
 * cipher's own Vercel route.
 */

export type Raw = Record<string, unknown>;
export interface Item {
  baseAsset: Raw;
  /** Percent through the curve, 0-100, or null when unknown. */
  bondingCurve: number | null;
}
export interface Snapshot {
  fresh: Item[];
  stretch: Item[];
  migrated: Item[];
  /** When Jupiter's board last answered (ms), 0 if never. */
  updatedAt: number;
}

export const STRETCH_MIN_CAP = 15_000;
export const STRETCH_MIN_FEES = 1;
export const MIGRATED_MIN_CAP = 20_000;
export const MIGRATED_MIN_FEES = 2;
export const NEW_MAX_DEV_PCT = 20;
/** Remembered this long after creation, as Axiom's oldest Final Stretch row. */
export const MEMORY_MS = 7 * 24 * 3600_000;
/** Below this on a re-read a remembered coin is dead and forgotten. */
export const FORGET_CAP = 3_000;
/** Launchpads Axiom hides by default, in Jupiter's names. */
export const HIDDEN = new Set(["met-dbc", "raydium-launchlab"]);

export const FILTERS = {
  recent: { maxDevHoldingsPercentage: NEW_MAX_DEV_PCT },
  aboutToGraduate: { minMcap: STRETCH_MIN_CAP, minFees: STRETCH_MIN_FEES },
  graduated: { minMcap: MIGRATED_MIN_CAP, minFees: MIGRATED_MIN_FEES },
};

type Board = Record<string, { pools?: { baseAsset?: Raw; bondingCurve?: unknown }[] } | undefined>;
export interface Sources {
  /** Jupiter's board, asked with FILTERS. */
  board(): Promise<Board>;
  /** Jupiter's figures for these coins, any number (split as needed). A
      re-read may carry the pool's curve percentage under CURVE. */
  search(mints: string[]): Promise<Raw[]>;
}

/* ---- the Pump.fun curve, from price (see apps/web/lib/beads/curve.ts) ---- */
const V_TOK0 = 1_073_000_191;
const K = 30 * V_TOK0;
const SELLABLE = 793_100_000;
export function pumpProgress(priceUsd: number, solUsd: number): number | null {
  if (!(priceUsd > 0) || !(solUsd > 0)) return null;
  const vSol = Math.sqrt((priceUsd / solUsd) * K);
  return Math.min(1, Math.max(0, (V_TOK0 - K / vSol) / SELLABLE)) * 100;
}

/** Where a re-read carries the pool's own curve figure, when it has one. */
export const CURVE = "_bondingCurve";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ms = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const mintOf = (t: Raw): string | null => (typeof t.id === "string" ? t.id : null);
/* The figure Beads shows as MC: price times total supply. */
const capOf = (t: Raw): number | null => num(t.fdv) ?? num(t.mcap);

/** Does this coin, as last read, belong in Final Stretch? */
export function inStretch(t: Raw, now: number): boolean {
  if (t.graduatedAt) return false;
  if (typeof t.launchpad === "string" && HIDDEN.has(t.launchpad)) return false;
  const born = ms(t.createdAt);
  if (born !== null && now - born > MEMORY_MS) return false;
  const cap = capOf(t);
  const fees = num(t.fees);
  return cap !== null && cap >= STRETCH_MIN_CAP && fees !== null && fees >= STRETCH_MIN_FEES;
}

/* A re-read from the search lacks the board's fees and parts of its audit;
   keep what the board said rather than lose it. Fees are a floor. */
function merge(old: Raw, fresh: Raw): Raw {
  const of = num(old.fees);
  const nf = num(fresh.fees);
  return {
    ...old,
    ...fresh,
    fees: of === null ? nf : nf === null ? of : Math.max(of, nf),
    audit: { ...((old.audit as Raw) ?? {}), ...((fresh.audit as Raw) ?? {}) },
  };
}

interface Memory {
  token: Raw;
  bondingCurve: number | null;
}

export class Pulse {
  private latest: { recent: Item[]; aboutToGraduate: Item[]; graduated: Item[] } = { recent: [], aboutToGraduate: [], graduated: [] };
  private memory = new Map<string, Memory>();
  updatedAt = 0;
  failures = 0;

  private src: Sources;
  constructor(src: Sources) {
    this.src = src;
  }

  get remembered(): number {
    return this.memory.size;
  }

  /** Ask Jupiter's board once. Everything in its Final Stretch is remembered. */
  async refresh(now: number): Promise<void> {
    let raw: Board;
    try {
      raw = await this.src.board();
    } catch (e) {
      this.failures++;
      throw e;
    }
    const read = (k: string): Item[] =>
      (raw[k]?.pools ?? []).flatMap((p) =>
        p.baseAsset && mintOf(p.baseAsset) ? [{ baseAsset: p.baseAsset, bondingCurve: num(p.bondingCurve) }] : [],
      );
    this.latest = { recent: read("recent"), aboutToGraduate: read("aboutToGraduate"), graduated: read("graduated") };
    for (const it of this.latest.aboutToGraduate) {
      const m = mintOf(it.baseAsset)!;
      const had = this.memory.get(m);
      this.memory.set(m, { token: had ? merge(had.token, it.baseAsset) : it.baseAsset, bondingCurve: it.bondingCurve });
    }
    /* A coin the board says has graduated is Migrated's, not ours. */
    for (const it of this.latest.graduated) this.memory.delete(mintOf(it.baseAsset)!);
    this.updatedAt = now;
  }

  /** Re-read every remembered coin the board is no longer showing. */
  async recheck(now: number, solUsd: number | null): Promise<void> {
    const onBoard = new Set(this.latest.aboutToGraduate.map((i) => mintOf(i.baseAsset)));
    const due = [...this.memory.keys()].filter((m) => !onBoard.has(m));
    for (let i = 0; i < due.length; i += 100) {
      const chunk = due.slice(i, i + 100);
      const got = await this.src.search(chunk);
      const byMint = new Map(got.flatMap((t) => (mintOf(t) ? [[mintOf(t)!, t] as const] : [])));
      for (const m of chunk) {
        const old = this.memory.get(m);
        const t = byMint.get(m);
        if (!old || !t) continue;
        const token = merge(old.token, t);
        const cap = capOf(token);
        const born = ms(token.createdAt);
        if (token.graduatedAt || (born !== null && now - born > MEMORY_MS) || (cap !== null && cap < FORGET_CAP)) {
          this.memory.delete(m);
          continue;
        }
        const price = num(token.usdPrice);
        const read = num(t[CURVE]);
        const bondingCurve =
          read ?? (token.launchpad === "pump.fun" && price !== null && solUsd ? pumpProgress(price, solUsd) : old.bondingCurve);
        delete token[CURVE];
        this.memory.set(m, { token, bondingCurve });
      }
    }
  }

  snapshot(now: number): Snapshot {
    const shown = (it: Item) => !(typeof it.baseAsset.launchpad === "string" && HIDDEN.has(it.baseAsset.launchpad));
    const stretch = new Map<string, Item>();
    for (const it of this.latest.aboutToGraduate) if (shown(it)) stretch.set(mintOf(it.baseAsset)!, it);
    for (const [m, mem] of this.memory) {
      if (!stretch.has(m) && inStretch(mem.token, now)) stretch.set(m, { baseAsset: mem.token, bondingCurve: mem.bondingCurve });
    }
    return {
      fresh: this.latest.recent.filter(shown),
      stretch: [...stretch.values()].sort((a, b) => (b.bondingCurve ?? 0) - (a.bondingCurve ?? 0)),
      migrated: this.latest.graduated.filter(shown).map((i) => ({ ...i, bondingCurve: 100 })),
      updatedAt: this.updatedAt,
    };
  }

  /** For a restart: the memory is the slow part to rebuild. */
  dump(): [string, Memory][] {
    return [...this.memory];
  }
  load(rows: unknown, now: number): number {
    if (!Array.isArray(rows)) return 0;
    for (const r of rows) {
      if (!Array.isArray(r) || typeof r[0] !== "string" || !r[1] || typeof r[1] !== "object") continue;
      const mem = r[1] as Memory;
      const born = ms(mem.token?.createdAt);
      if (born !== null && now - born > MEMORY_MS) continue;
      this.memory.set(r[0], { token: mem.token, bondingCurve: num(mem.bondingCurve) });
    }
    return this.memory.size;
  }
}

/* ---- the real sources ---- */
const GEMS = "https://datapi.jup.ag/v1/pools/gems";
const SEARCH = "https://lite-api.jup.ag/tokens/v2/search";
const POOLS = "https://datapi.jup.ag/v1/pools";

export const jupiter: Sources = {
  async board() {
    const res = await fetch(GEMS, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(FILTERS),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`board ${res.status}`);
    return (await res.json()) as Board;
  },
  /*
   * Jupiter's pool data first: it carries fees, the curve percentage and the
   * holder make-up (snipers, insiders) that the public search leaves out.
   * 50 coins a call, checked 18 Dec 2026. The public search is the fallback.
   */
  async search(mints) {
    if (mints.length === 0) return [];
    const out: Raw[] = [];
    try {
      for (let i = 0; i < mints.length; i += 50) {
        const res = await fetch(`${POOLS}?assetIds=${mints.slice(i, i + 50).join(",")}`, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) throw new Error(`pools ${res.status}`);
        const j = (await res.json()) as { pools?: { baseAsset?: Raw; bondingCurve?: unknown }[] };
        for (const p of j.pools ?? []) if (p.baseAsset) out.push({ ...p.baseAsset, [CURVE]: p.bondingCurve ?? null });
      }
      return out;
    } catch {
      const res = await fetch(`${SEARCH}?query=${mints.join(",")}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`search ${res.status}`);
      const a = await res.json();
      return Array.isArray(a) ? (a as Raw[]) : [];
    }
  },
};
