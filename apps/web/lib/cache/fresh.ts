/**
 * Fresh, or fetched. Never old.
 *
 * WHY THIS EXISTS INSTEAD OF `next: { revalidate }`. Next's fetch cache is
 * stale-while-revalidate: once an entry is past its window, the NEXT caller is
 * still handed the old copy and the refresh happens behind it. The window
 * bounds how often the upstream is asked; it does not bound how old an answer
 * can be. On a site with steady traffic the two are the same thing. On one
 * that sat idle they are not — measured 13 Nov 2026, the first request after a
 * quiet spell was served SOL at $104.37 from a block forty days old while the
 * market was $80.57, and the chart's first load came from the same cache.
 * Every screen corrected itself on its next poll, which is exactly the
 * "wrong, then right after a refresh" that was reported against the chart in
 * October and fixed there one layer too high.
 *
 * So the rule here is the one people assume a cache has: an entry younger than
 * its window is served, anything older is fetched again before anyone sees it.
 * Concurrent callers share the one request in flight, which is what keeps a
 * hundred open terminals from being a hundred upstream calls.
 *
 * A FAILED LOAD IS NOT CACHED. The next caller tries again, and the error goes
 * to everyone who was waiting on that attempt.
 *
 * cipher: in memory, so the window is per server instance rather than per
 * deployment — N warm instances are N upstream requests per window, not one.
 * That is comfortably inside the Jupiter allowance at today's traffic. When it
 * is not, this becomes a shared store (Vercel KV / Redis) behind the same two
 * functions and no caller changes.
 */

interface Entry {
  at: number;
  value: unknown;
}

const kept = new Map<string, Entry>();
const flying = new Map<string, Promise<unknown>>();

/** Enough for every token a busy instance is asked about; oldest goes first. */
const MAX_ENTRIES = 500;

export async function fresh<T>(
  key: string,
  windowMs: number,
  load: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  if (windowMs > 0) {
    const hit = kept.get(key);
    if (hit && now() - hit.at < windowMs) return hit.value as T;
  }

  const already = flying.get(key);
  if (already) return already as Promise<T>;

  const going = load()
    .then((value) => {
      if (windowMs > 0) {
        /* Re-inserting moves the key to the end, so the Map's own order is
           the eviction order and nothing else has to track age. */
        kept.delete(key);
        kept.set(key, { at: now(), value });
        if (kept.size > MAX_ENTRIES) {
          const oldest = kept.keys().next().value;
          if (oldest !== undefined) kept.delete(oldest);
        }
      }
      return value;
    })
    .finally(() => {
      flying.delete(key);
    });

  flying.set(key, going);
  return going;
}

/** For tests: forget everything. */
export function forget(): void {
  kept.clear();
  flying.clear();
}
