import type { Bead } from "../beads/rows.ts";

/**
 * LAUNCHES (29 Dec 2026): the user's design, built on Beads' live feed.
 *
 * Beads gathers the coins; this file decides how the Launches page reads
 * them: which lane, in what order, through which of the trader's filters,
 * and where each one sits on the "Who is climbing" map.
 *
 * PURE: no fetch, no clock, no React. `now` is passed in.
 *
 * Every number here comes from a Bead, so from the chain via the relay and
 * Jupiter. The mockup's "pro traders", "watching" and creator follower
 * counts are left out: Cipher has no source for them, and a number with no
 * source is a number we would be inventing.
 */

export type Lane = 0 | 1 | 2;

/** The three stages of a launchpad coin, named the user's way (29 Dec 2026):
 *  launch (just created), bonding (its curve filling), graduation (moved to
 *  a real pool). The stage alone decides the lane; no market-cap or fee rule. */
export const LANES = [
  { col: "fresh", title: "Just launched", empty: "Waiting for the next launch…" },
  { col: "stretch", title: "Bonding", empty: "No coin is bonding right now." },
  { col: "migrated", title: "Graduation", empty: "No graduations heard yet." },
] as const;

export type SortKey = "new" | "prog" | "mc" | "vol" | "net" | "hold";

export const SORTS: Record<SortKey, string> = {
  new: "Newest",
  prog: "Nearly full",
  mc: "Market cap",
  vol: "Volume",
  net: "Net buying",
  hold: "Holders",
};

/** A graduated coin is off its curve, so "Nearly full" means nothing there. */
export const sortsFor = (lane: Lane): SortKey[] =>
  (Object.keys(SORTS) as SortKey[]).filter((s) => s !== "prog" || lane < 2);

export type Metric = "mc" | "vol" | "age" | "hold" | "tx" | "prog" | "top" | "dev" | "snip" | "ins" | "bun" | "fees";

export const METRICS: Record<Metric, { label: string; unit: "$" | "%" | "min" | "SOL" | "" }> = {
  mc: { label: "Market cap", unit: "$" },
  vol: { label: "Volume", unit: "$" },
  age: { label: "Age, minutes", unit: "min" },
  hold: { label: "Holders", unit: "" },
  tx: { label: "Trades", unit: "" },
  prog: { label: "Curve filled", unit: "%" },
  top: { label: "Top 10", unit: "%" },
  dev: { label: "Creator", unit: "%" },
  snip: { label: "Snipers", unit: "%" },
  ins: { label: "Insiders", unit: "%" },
  bun: { label: "Bundles", unit: "" },
  fees: { label: "Fees paid, SOL", unit: "SOL" },
};

export const metricsFor = (lane: Lane): Metric[] =>
  (Object.keys(METRICS) as Metric[]).filter((m) => m !== "prog" || lane < 2);

/** The five "who holds it" figures on every row, each with a limit the trader sets. */
export type Check = "top" | "dev" | "snip" | "ins" | "bun";
export const CHECKS: Check[] = ["top", "dev", "snip", "ins", "bun"];
export const DEFAULT_LIMITS: Record<Check, number> = { top: 25, dev: 5, snip: 5, ins: 10, bun: 5 };

/** One filter on one lane. `links` means "has an X account, website or Telegram". */
export type Rule = { lane: Lane; m: "links" } | { lane: Lane; m: Metric; op: ">" | "<"; v: number };

/** The figure a filter, a sort or a check reads. Null when Cipher does not know it. */
export function value(b: Bead, m: Metric, lane: Lane, now: number): number | null {
  switch (m) {
    case "mc":
      return b.capUsd;
    case "vol":
      return b.volumeUsd;
    case "age":
      return b.createdAt === null ? null : Math.max(0, (now - b.createdAt) / 60_000);
    case "hold":
      return b.holders !== null && b.holders > 0 ? b.holders : null;
    case "tx":
      return b.buys === null || b.sells === null ? null : b.buys + b.sells;
    case "prog":
      return lane === 2 ? 100 : b.progress === null ? null : b.progress * 100;
    case "top":
      return b.topHoldersPct;
    case "dev":
      return b.devPct;
    case "snip":
      return b.sniperPct;
    case "ins":
      return b.insiderPct;
    case "bun":
      return b.bundles;
    case "fees":
      return b.feesSol;
  }
}

/**
 * Does a coin pass this lane's filters?
 *
 * A figure Cipher does not know FAILS a filter on it. Someone who asked for
 * "top 10 under 25%" is asking to be kept away from concentrated coins; a
 * coin whose holders have not been counted yet has not shown it is safe.
 */
export function passes(b: Bead, lane: Lane, rules: Rule[], now: number): boolean {
  for (const r of rules) {
    if (r.lane !== lane) continue;
    if (r.m === "links") {
      if (!b.twitter && !b.website && !b.telegram) return false;
      continue;
    }
    const v = value(b, r.m, lane, now);
    if (v === null) return false;
    if (r.op === ">" ? v < r.v : v > r.v) return false;
  }
  return true;
}

/** Sorted copy. Unknown figures go last whatever the order, never first. */
export function sortBeads(list: Bead[], key: SortKey, lane: Lane, now: number): Bead[] {
  const read = (b: Bead): number | null => {
    /* A coin nobody can price cannot be bought, so it is never "nearly full"
       or "biggest" ahead of one that can: seen 29 Dec 2026, unpriced coins
       Jupiter called 99% filled sat on top of Bonding. */
    if (key !== "new" && b.priceUsd === null) return null;
    if (key === "new") {
      const t = lane === 2 ? (b.graduatedAt ?? b.createdAt) : b.createdAt;
      return t;
    }
    if (key === "net") return b.netBuyUsd;
    return value(b, key === "prog" ? "prog" : key, lane, now);
  };
  return [...list].sort((a, b) => {
    const x = read(a);
    const y = read(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  });
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/**
 * Left to right on the map, 0-100: how far through its launch the coin is.
 *
 * The first fifth of the curve gets a wider stretch than its share (9%-24%),
 * because that is where most coins are and where they would otherwise sit
 * on top of each other. Graduated coins sit in the shaded band on the right,
 * spread by market cap from $30K to $180K on a log scale.
 */
export function mapX(b: Bead, lane: Lane): number {
  if (lane === 2) {
    const cap = b.capUsd ?? 30_000;
    return 83 + clamp(Math.log(Math.max(cap, 1) / 30_000) / Math.log(6), 0, 1) * 14;
  }
  const p = clamp((b.progress ?? 0) * 100, 0, 100);
  return p <= 20 ? 9 + (p / 20) * 15 : 24 + ((p - 20) / 80) * 56;
}

/** Share of trades that were buys, 0..1; null with no trades counted. */
export function buyShare(b: Bead): number | null {
  if (b.buys === null || b.sells === null) return null;
  const t = b.buys + b.sells;
  return t > 0 ? b.buys / t : null;
}

/** Top to bottom on the map, 12-88: more buying is higher. No trades sits on the middle line. */
export function mapY(b: Bead): number {
  const s = buyShare(b);
  return s === null ? 50 : clamp(50 - (s - 0.5) * 230, 12, 88);
}

const money = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n)}`;

/** A rule as the pill above the lanes says it: "Bonding: Top 10 under 25%". */
export function ruleWords(r: Rule): string {
  const where = `${LANES[r.lane].title}: `;
  if (r.m === "links") return `${where}has X, website or Telegram`;
  const { label, unit } = METRICS[r.m];
  const v =
    unit === "$" ? money(r.v) : unit === "%" ? `${r.v}%` : unit === "SOL" ? `${r.v} SOL` : unit === "min" ? `${r.v}m` : String(r.v);
  return `${where}${label.split(",")[0]} ${r.op === "<" ? "under" : "over"} ${v}`;
}
