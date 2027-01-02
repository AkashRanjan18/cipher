/**
 * The last thing a screen showed, kept so the next visit opens with it.
 *
 * 2 Jan 2027, the user: every page switch and reload started from empty and
 * filled in over one to three seconds. Each hook now writes what it drew
 * here and reads it back on mount, then refreshes as before — so a page opens
 * with the figures from a moment ago and moves to live ones within a second.
 *
 *   memory          survives moving between pages (the app never reloads)
 *   sessionStorage  survives a reload; gone when the tab closes
 *
 * FOR DISPLAY ONLY, like poll(). A remembered figure is never a price to
 * trade at: anything that trades reads its own fresh price, and screens that
 * offer a one-tap trade keep it off until their first live read (see
 * `fresh` in components/launches/use-launch-feed.ts). Every entry carries its
 * age and is refused past the caller's limit, so a stale screen is never
 * passed off as the current one.
 */

interface Entry<T> {
  at: number;
  v: T;
}

const mem = new Map<string, Entry<unknown>>();
const PREFIX = "cipher:screen:";

export function recall<T>(key: string, maxAgeMs: number): T | null {
  let e = mem.get(key) as Entry<T> | undefined;
  if (!e && typeof sessionStorage !== "undefined") {
    try {
      const raw = sessionStorage.getItem(PREFIX + key);
      if (raw) {
        e = JSON.parse(raw) as Entry<T>;
        mem.set(key, e);
      }
    } catch {
      /* private mode or a full store: no memory, same as a first visit */
    }
  }
  if (!e || Date.now() - e.at > maxAgeMs) return null;
  return e.v;
}

/* Writing a large board on every five-second refresh would cost a few
   milliseconds each time for a value only read on the next visit, so the
   storage copy is written at most this often; memory is always current. */
const STORE_EVERY_MS = 3_000;
const stored = new Map<string, number>();
const pendingWrite = new Map<string, ReturnType<typeof setTimeout>>();

export function remember<T>(key: string, v: T): void {
  const e: Entry<T> = { at: Date.now(), v };
  mem.set(key, e);
  if (typeof sessionStorage === "undefined") return;
  const write = () => {
    pendingWrite.delete(key);
    stored.set(key, Date.now());
    try {
      sessionStorage.setItem(PREFIX + key, JSON.stringify(mem.get(key)));
    } catch {
      /* quota: keep memory only */
    }
  };
  const wait = (stored.get(key) ?? 0) + STORE_EVERY_MS - Date.now();
  if (wait <= 0) return write();
  if (!pendingWrite.has(key)) pendingWrite.set(key, setTimeout(write, wait));
}

/** Drop everything remembered, e.g. on sign-out, so the next person sees none of it. */
export function forgetAll(): void {
  mem.clear();
  if (typeof sessionStorage === "undefined") return;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(PREFIX)) sessionStorage.removeItem(k);
    }
  } catch {}
}
