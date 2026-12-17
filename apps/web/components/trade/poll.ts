/**
 * Refresh something on screen every `ms` — but only while someone can see it.
 *
 * Every panel used to run its own setInterval forever, hidden tab or not. One
 * signed-in tab left open in the background made ~40 server calls a minute,
 * around the clock, and on Vercel's metered memory that is the whole monthly
 * allowance (18 Dec 2026). A hidden tab now makes none; coming back to it
 * refreshes at once, so nothing on screen is ever older than it was before.
 *
 * FOR DISPLAY ONLY. Nothing that trades, fires a stop or books a fill may use
 * this: those must keep running with the tab hidden, and real stops already
 * run at Jupiter with no tab at all.
 *
 * Returns the cleanup, for a useEffect to return.
 */
export function poll(fn: () => void, ms: number): () => void {
  const hidden = () => typeof document !== "undefined" && document.hidden;
  const id = setInterval(() => {
    if (!hidden()) fn();
  }, ms);
  const back = () => {
    if (!hidden()) fn();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", back);
  return () => {
    clearInterval(id);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", back);
  };
}
