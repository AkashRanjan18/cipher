import { displayCap, type TokenInfo, type TokenWindow } from "../chain/tokens.ts";
import { poolLiquidityUsd, shown, type Flow } from "./live-flow.ts";

/**
 * What /api/beads adds to Jupiter's token: fields Jupiter returns that
 * cipher's shared TokenInfo does not carry. Read in the route from the raw
 * response, so the shared parser stays untouched.
 */
export interface BeadExtras {
  /** How many of this dev's coins have graduated. */
  devMigrations?: number | null;
  twitter?: string | null;
  website?: string | null;
  telegram?: string | null;
  /** Fees traders have paid on it, in SOL. Only Jupiter's board reports it. */
  feesSol?: number | null;
  /** 0..1 through its curve, as Jupiter reads it, for any launchpad. */
  bonding?: number | null;
  /* Holder make-up, as Jupiter's board reports it. Percent of supply. */
  sniperPct?: number | null;
  insiderPct?: number | null;
  botPct?: number | null;
  /** How many bundled buys it has had (Jupiter reports a count, not a share). */
  bundles?: number | null;
  /** When the dev's wallet was first funded (ms). A fresh wallet is a burner. */
  devFundedAt?: number | null;
  /** Someone paid DexScreener for its listing. */
  dexPaid?: boolean | null;
}
export type BeadToken = TokenInfo & BeadExtras;
import { bondingProgress } from "./curve.ts";

/**
 * Beads: cipher's live board of new coins, in Axiom Pulse's three columns.
 *
 * The rules are Axiom's own defaults, read from axiom.trade/pulse on
 * 18 Dec 2026 (the filters it saves in the browser, `pulseUserState`):
 *
 *   New Pairs      still on the curve; the dev holds at most 20%
 *   Final Stretch  still on the curve; market cap at least $15K
 *   Migrated       left the curve; market cap at least $20K
 *
 *   ...and both of the last two need fees paid: 1 SOL and 2 SOL.
 *
 * Fees come only from Jupiter's board (/api/beads/board). Final Stretch
 * needs them reported; Migrated, where the relay hears a graduation before
 * any board does, is judged on its cap until they are.
 *
 * PURE: no fetch, no clock, no React. The hook gathers three sources and
 * hands them here; this decides what each row says and which column it is in.
 *
 *   relay launches     every Pump.fun launch the moment it happens (instant)
 *   relay graduations  every Pump.fun graduation the moment it happens
 *   Jupiter            icon, holders, volume, buys/sells, audit — seconds
 *                      behind, and the only source for other launchpads
 *   live prices        the relay's chain-read price for visible rows
 *
 * NOTHING INVENTED. A field no source has reported is null and is drawn as a
 * dash. A coin Jupiter has not seen yet is marked `checked: false`, because
 * no safety check has run on it.
 */

/** Market cap from which a coin still on its curve is in Final Stretch. */
export const STRETCH_MIN_CAP = 15_000;
/**
 * Older than this, a coin "still on its curve" is not: some launchpads
 * (stonkfun, metadao) never report a graduation, and on 18 Dec 2026 that put
 * a 108-day-old $12M coin and a 497-day-old $40M one in Final Stretch. The
 * oldest row Axiom's own Final Stretch showed that day was seven days old.
 */
export const STRETCH_MAX_AGE_MS = 7 * 24 * 3600_000;
/** Below this a graduated coin is a dead pool, not a migration worth showing. */
export const MIGRATED_MIN_CAP = 20_000;
/**
 * Launchpads Axiom's Pulse leaves out by default (its saved protocol list,
 * 18 Dec 2026: Meteora's generic virtual curve and Raydium LaunchLab are
 * off). In Jupiter's naming those are "met-dbc" and "raydium-launchlab".
 * Bags, Believe and Jupiter Studio run on Meteora too, but Jupiter names
 * them separately, so they stay.
 */
export const HIDDEN_LAUNCHPADS = new Set(["met-dbc", "raydium-launchlab"]);
/** How long a graduation Jupiter has not read yet is shown anyway. */
export const UNCHECKED_GRACE_MS = 60_000;
/** Fees paid, in SOL, that each column asks for. */
export const STRETCH_MIN_FEES = 1;
export const MIGRATED_MIN_FEES = 2;
/** New Pairs hides coins whose dev still holds more than this percent. */
export const NEW_MAX_DEV_PCT = 20;
/** How far a live price may stray from Jupiter's before it is ignored. */
export const LIVE_BAND = 5;
/** Rows per column. */
export const PER_COLUMN = 60;

export interface Bead {
  mint: string;
  symbol: string;
  name: string;
  icon: string | null;
  launchpad: string | null;
  /** When it was created (ms): the relay's sighting, else Jupiter's record. */
  createdAt: number | null;
  graduatedAt: number | null;
  priceUsd: number | null;
  capUsd: number | null;
  /** 0..1 through a Pump.fun curve; null when not on one or unknown. */
  progress: number | null;
  holders: number | null;
  liquidityUsd: number | null;
  /** Volume, buys and sells over the longest window Jupiter has for it. */
  volumeUsd: number | null;
  buys: number | null;
  sells: number | null;
  window: "5m" | "1h" | "24h" | null;
  topHoldersPct: number | null;
  devPct: number | null;
  /** How many tokens this dev has minted. The best single rug signal. */
  devMints: number | null;
  /** How many of them graduated. 1 of 1500 says something 3 of 4 does not. */
  devMigrations: number | null;
  /** Bought minus sold, in USD, over the same window as volume. */
  netBuyUsd: number | null;
  twitter: string | null;
  website: string | null;
  telegram: string | null;
  feesSol: number | null;
  sniperPct: number | null;
  insiderPct: number | null;
  botPct: number | null;
  bundles: number | null;
  devFundedAt: number | null;
  dexPaid: boolean | null;
  /** "@handle" from its X link, for the line under the name. */
  handle: string | null;
  /** True once Jupiter knows the coin, i.e. some safety data exists. */
  checked: boolean;
}

export interface RelayNew {
  mint: string;
  symbol: string | null;
  name: string | null;
  seenAt: number;
  price: { usd: number; marketCapUsd: number } | null;
}
export interface RelayGraduated {
  mint: string;
  symbol: string | null;
  graduatedAt: number;
}

export interface Sources {
  launches: RelayNew[];
  graduations: RelayGraduated[];
  /** Everything Jupiter has told us, by mint. */
  jupiter: Record<string, BeadToken>;
  /** Live USD prices from the relay, by mint. */
  live: Record<string, number>;
  solUsd: number | null;
  /** The relay's trades since Jupiter's last read, by mint (live-flow.ts). */
  flow?: Record<string, Flow>;
  /** The clock, passed in so this file stays pure. */
  now: number;
}

export interface Columns {
  fresh: Bead[];
  stretch: Bead[];
  migrated: Bead[];
}

const ms = (iso: string | null): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/* The longest window with any trading in it: a two-minute-old coin has a 5m
   block and nothing else, and its 24h figure would be null, not zero. */
export type Activity = Pick<Bead, "volumeUsd" | "netBuyUsd" | "buys" | "sells" | "window">;
const NO_ACTIVITY: Activity = { volumeUsd: null, netBuyUsd: null, buys: null, sells: null, window: null };

export function activity(t: TokenInfo): Activity {
  for (const k of ["24h", "1h", "5m"] as const) {
    const w: TokenWindow | null = t.windows[k];
    if (w && w.buys + w.sells > 0) {
      return {
        volumeUsd: w.buyVolumeUsd + w.sellVolumeUsd,
        netBuyUsd: w.buyVolumeUsd - w.sellVolumeUsd,
        buys: w.buys,
        sells: w.sells,
        window: k,
      };
    }
  }
  return NO_ACTIVITY;
}

/* x.com/name, or a post by name, -> "@name", as Axiom prints it. A
   community or other /i/ link names nobody and gets none. */
function handleOf(u: string | null): string | null {
  const m = u?.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:\/status\/\d+)?\/?(?:\?.*)?$/);
  return m && !["i", "home", "search", "intent"].includes(m[1].toLowerCase()) ? `@${m[1]}` : null;
}

const link = (u: string | null | undefined): string | null =>
  typeof u === "string" && /^https:\/\//.test(u) ? u : null;

function bead(mint: string, s: Sources, relay: RelayNew | undefined, grad: RelayGraduated | undefined): Bead | null {
  const j = s.jupiter[mint];
  if (!j && !relay && !grad) return null;

  /* Price: the relay's live chain read wins; then Jupiter; then the relay's
     launch snapshot. The cap scales with whichever price is used. */
  /*
   * A live price more than LIVE_BAND times away from Jupiter's is not a
   * price move, it is a misread: measured 18 Dec 2026, a just-migrated coin
   * Jupiter priced at $0.00000015 came through live at ~$0.16 and showed a
   * $163M cap with six holders. Jupiter's figure stands until they agree.
   */
  const rawLive = s.live[mint];
  const live =
    rawLive && j && j.priceUsd > 0 && (rawLive / j.priceUsd > LIVE_BAND || j.priceUsd / rawLive > LIVE_BAND)
      ? undefined
      : rawLive;
  const jCap = j ? displayCap(j) : null;
  let priceUsd: number | null = null;
  let capUsd: number | null = null;
  if (live && live > 0) {
    priceUsd = live;
    capUsd = j && jCap && j.priceUsd > 0 ? jCap * (live / j.priceUsd) : live * 1e9;
  } else if (j && j.priceUsd > 0) {
    priceUsd = j.priceUsd;
    capUsd = jCap;
  } else if (relay?.price) {
    priceUsd = relay.price.usd;
    capUsd = relay.price.marketCapUsd;
  }

  const launchpad = j?.launchpad ?? (relay || grad ? "pump.fun" : null);
  const graduatedAt = grad?.graduatedAt ?? ms(j?.graduatedAt ?? null);
  const a0 = j ? activity(j) : NO_ACTIVITY;
  const f = s.flow?.[mint];
  const a = f ? { ...a0, ...shown(a0, f, s.now) } : a0;
  /* A graduated coin's pool is read live; a curve keeps Jupiter's figure. */
  const poolLiq = graduatedAt || j?.lifecycle === "graduated" ? poolLiquidityUsd(f, j ? j.liquidityUsd : null) : null;

  return {
    mint,
    symbol: (j?.symbol || relay?.symbol || grad?.symbol || "").slice(0, 16),
    name: (j?.name || relay?.name || "").slice(0, 40),
    icon: j?.icon ?? null,
    launchpad,
    createdAt: relay?.seenAt ?? ms(j?.createdAt ?? null),
    graduatedAt,
    priceUsd,
    capUsd,
    /* Jupiter's own curve reading when it has one, any launchpad; the
       price-derived Pump.fun figure covers a launch it has not read yet. */
    progress: graduatedAt ? 1 : (j?.bonding ?? bondingProgress(priceUsd, s.solUsd, launchpad)),
    holders: j ? j.holderCount : null,
    liquidityUsd: poolLiq ?? (j ? j.liquidityUsd : null),
    ...a,
    topHoldersPct: j?.audit?.topHoldersPercentage ?? null,
    devPct: j?.audit?.devBalancePercentage ?? null,
    devMints: j?.audit?.devMints ?? null,
    devMigrations: j?.devMigrations ?? null,
    twitter: link(j?.twitter),
    website: link(j?.website),
    telegram: link(j?.telegram),
    feesSol: j?.feesSol ?? null,
    sniperPct: j?.sniperPct ?? null,
    insiderPct: j?.insiderPct ?? null,
    botPct: j?.botPct ?? null,
    bundles: j?.bundles ?? null,
    devFundedAt: j?.devFundedAt ?? null,
    dexPaid: j?.dexPaid ?? null,
    handle: handleOf(link(j?.twitter)),
    checked: !!j,
  };
}

/** Every source in, three sorted columns out. */
export function columns(s: Sources): Columns {
  const relayNew = new Map(s.launches.map((r) => [r.mint, r]));
  const relayGrad = new Map(s.graduations.map((g) => [g.mint, g]));
  const mints = new Set([...relayNew.keys(), ...relayGrad.keys(), ...Object.keys(s.jupiter)]);

  const fresh: Bead[] = [];
  const stretch: Bead[] = [];
  const migrated: Bead[] = [];
  for (const m of mints) {
    const b = bead(m, s, relayNew.get(m), relayGrad.get(m));
    if (!b) continue;
    const j = s.jupiter[m];
    /* Legacy coins (SOL, BONK) never had a curve: not Beads' business. */
    if (j && j.lifecycle === "legacy") continue;
    if (b.launchpad && HIDDEN_LAUNCHPADS.has(b.launchpad)) continue;
    /* A cap nobody has reported yet is not a reason to hide a coin: a
       graduation heard on the relay a second ago has no price until the
       next read, and it is exactly the row a trader is waiting for. */
    const cap = b.capUsd;
    const stale = b.createdAt !== null && s.now - b.createdAt > STRETCH_MAX_AGE_MS;
    if (b.graduatedAt !== null || j?.lifecycle === "graduated") {
      /* Unpriced and unchecked: just heard. Unpriced and checked: Jupiter
         looked and found nothing to price — a dead pool. */
      /* Unchecked is shown only in its first minute: the relay replays its
         last 50 graduations on connect, and rows that blank and then vanish
         once Jupiter's figures fail the cap are noise, not news. */
      const justNow = b.graduatedAt !== null && s.now - b.graduatedAt < UNCHECKED_GRACE_MS;
      const paid = b.feesSol === null || b.feesSol >= MIGRATED_MIN_FEES;
      if (cap === null ? !b.checked && justNow : cap >= MIGRATED_MIN_CAP && paid) migrated.push(b);
    } else if (stale) {
      continue;
    } else if (cap !== null && cap >= STRETCH_MIN_CAP) {
      /* Fees must be REPORTED, not merely absent: a three-holder coin a
         single wallet pushed past $15K has a cap and no fees to speak of.
         Axiom keeps it out of Final Stretch; it stays in New Pairs. */
      if (b.feesSol !== null && b.feesSol >= STRETCH_MIN_FEES) stretch.push(b);
      else if (b.devPct === null || b.devPct <= NEW_MAX_DEV_PCT) fresh.push(b);
    } else if (b.devPct === null || b.devPct <= NEW_MAX_DEV_PCT) {
      fresh.push(b);
    }
  }

  const newest = (a: Bead, b: Bead) => (b.createdAt ?? 0) - (a.createdAt ?? 0);
  fresh.sort(newest);
  stretch.sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0) || newest(a, b));
  migrated.sort((a, b) => (b.graduatedAt ?? 0) - (a.graduatedAt ?? 0) || newest(a, b));
  return {
    fresh: fresh.slice(0, PER_COLUMN),
    stretch: stretch.slice(0, PER_COLUMN),
    migrated: migrated.slice(0, PER_COLUMN),
  };
}

/* One coin's row with no column rule applied: the Launches page
   (lib/launches/board.ts) shows every coin and lets the trader filter. */
export { bead as beadRow };
