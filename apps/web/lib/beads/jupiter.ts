import { fromJupiter } from "../chain/tokens.ts";
import type { BeadExtras, BeadToken } from "./rows.ts";

/**
 * Jupiter's raw token -> a BeadToken: the shared TokenInfo plus the fields
 * Beads needs that TokenInfo does not carry. Used by both Beads routes.
 *
 * Only an https link is passed on: socials are written by whoever launched
 * the coin.
 */
export function beadToken(raw: Record<string, unknown>, bondingCurve?: unknown): BeadToken {
  const url = (v: unknown) => (typeof v === "string" && v.startsWith("https://") ? v : null);
  const time = (v: unknown) => {
    const t = typeof v === "string" ? Date.parse(v) : NaN;
    return Number.isFinite(t) ? t : null;
  };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const audit = (raw.audit ?? {}) as Record<string, unknown>;
  const pct = num(bondingCurve);
  const extras: BeadExtras = {
    devMigrations: num(audit.devMigrations),
    twitter: url(raw.twitter),
    website: url(raw.website),
    telegram: url(raw.telegram),
    feesSol: num(raw.fees),
    bonding: pct === null ? null : Math.min(1, Math.max(0, pct / 100)),
    sniperPct: num(audit.sniperPct),
    insiderPct: num(audit.insiderPct),
    botPct: num(audit.botHoldersPercentage),
    bundles: num((audit.bundlerStats as Record<string, unknown> | undefined)?.totalBundles),
    devFundedAt: time(audit.devFundedAt),
    /* Present only on the board; the search endpoint is silent on it, which
       is null (unknown), not false. */
    dexPaid: "dexPaidAt" in raw ? raw.dexPaidAt != null : null,
  };
  return { ...fromJupiter(raw), ...extras };
}

/**
 * Two reads of the same coin, newest wins, except where the newer read is
 * silent: the search endpoint has no fees or curve figure, the board has
 * them, and a coin read by both must not lose them every five seconds.
 */
export function mergeToken(prev: BeadToken | undefined, next: BeadToken): BeadToken {
  if (!prev) return next;
  const keep = <K extends keyof BeadExtras>(k: K) => (next[k] ?? prev[k] ?? null) as BeadToken[K];
  return {
    ...next,
    devMigrations: keep("devMigrations"),
    twitter: keep("twitter"),
    website: keep("website"),
    telegram: keep("telegram"),
    /* A floor: Jupiter's figure is a recent window, so the largest one ever
       seen is the least the coin has paid in its life (see the relay's
       apps/indexer/src/pulse.ts). Never let a newer, smaller read lower it. */
    feesSol: Math.max(next.feesSol ?? -1, prev.feesSol ?? -1) < 0 ? null : Math.max(next.feesSol ?? 0, prev.feesSol ?? 0),
    bonding: keep("bonding"),
    sniperPct: keep("sniperPct"),
    insiderPct: keep("insiderPct"),
    botPct: keep("botPct"),
    bundles: keep("bundles"),
    devFundedAt: keep("devFundedAt"),
    dexPaid: keep("dexPaid"),
  };
}
