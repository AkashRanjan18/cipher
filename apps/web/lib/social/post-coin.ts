import { displayCap, fromJupiter } from "../chain/tokens.ts";

/**
 * Where a coin stands right now, for the stamp on a post. Read here, on the
 * server, so the "at $136K" under a post is Jupiter's figure at the moment it
 * was written and never the browser's. Null on any failure: the post still
 * goes up, just without a stamp, which is true rather than wrong.
 */
export async function coinNow(mint: string): Promise<{ symbol: string; priceUsd: number; capUsd: number | null } | null> {
  try {
    const r = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${mint}`, { cache: "no-store", signal: AbortSignal.timeout(4_000) });
    if (!r.ok) return null;
    const list = (await r.json()) as Record<string, unknown>[];
    const raw = list.find((t) => t.id === mint);
    if (!raw) return null;
    const t = fromJupiter(raw);
    return { symbol: t.symbol, priceUsd: t.priceUsd, capUsd: displayCap(t) };
  } catch {
    return null;
  }
}
