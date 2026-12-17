import { fresh } from "@/lib/cache/fresh";
import { fromJupiter } from "@/lib/chain/tokens";
import { buyRefusal } from "@/lib/live/safety";

/**
 * The network half of lib/live/safety.ts: fetch the coin, then ask the rule.
 * Kept apart because the test runner cannot load `@/` imports.
 */

const SEARCH = "https://lite-api.jup.ag/tokens/v2/search";

/** Look the coin up by its mint and decide. */
export async function checkBuy(mint: string): Promise<string | null> {
  let raw: Record<string, unknown>[];
  try {
    raw = await fresh(`safety:${mint}`, 60_000, async () => {
      const res = await fetch(`${SEARCH}?query=${encodeURIComponent(mint)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`token search ${res.status}`);
      return (await res.json()) as Record<string, unknown>[];
    });
  } catch (e) {
    console.error("[cipher] safety lookup failed:", mint, e);
    return "I couldn't check this coin's safety just now, so I didn't buy it. Nothing was traded.";
  }
  const row = Array.isArray(raw) ? raw.find((r) => r.id === mint) : undefined;
  return buyRefusal(row ? fromJupiter(row) : null);
}
