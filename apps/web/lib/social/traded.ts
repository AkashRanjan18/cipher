/**
 * "A trade just filled", told to the page, so the Add a post prompt can
 * appear right after it (fomo shows Add thesis on the trade confirmation for
 * a few seconds). A window event rather than a callback threaded through the
 * ticket, Sana and the positions list: all three trade through one function,
 * and that function is the one place that knows a fill happened.
 */
export const TRADED_EVENT = "cipher:traded";

export interface Traded {
  mint: string;
  label: string;
  side: "buy" | "sell";
  usd: number;
}

export function emitTraded(t: Traded): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<Traded>(TRADED_EVENT, { detail: t }));
}

/** Posts changed (written, liked, deleted): lists refetch. */
export const POSTED_EVENT = "cipher:posted";
export function emitPosted(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(POSTED_EVENT));
}
