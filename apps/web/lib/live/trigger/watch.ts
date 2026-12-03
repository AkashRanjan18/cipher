/**
 * The server watching real resting orders with every tab closed.
 *
 * Jupiter's keeper already FIRES a limit or a stop with nobody looking; what
 * needed the person was cipher booking it, because reading their order
 * history takes their Jupiter session. So the session is kept on the server,
 * sealed (lib/crypto/seal.ts), and the minute worker runs sync() for every
 * active one: a fill lands in the positions and the bell within a minute,
 * and goes to their phone if they turned alerts on.
 *
 * ONE HOLDER ROTATES THE TOKEN. Jupiter rotates the refresh token on every
 * use and revokes the whole session if an old one is replayed, so the
 * browser never holds it once the server does, and every rotation, from a
 * tab or from the worker, goes through claimRefresh().
 */

import { canSeal, seal, unseal } from "../../crypto/seal.ts";
import { claimRefresh, dueSessions, killSession, loadSession, markSynced, releaseClaim, saveRotation, storeSession } from "../../db/jupiter-sessions.ts";
import { notify } from "../../db/notifications.ts";
import { jup } from "./jupiter.ts";
import { sync } from "./service.ts";

const msOf = (v: unknown, now: number): number => {
  const t = typeof v === "number" ? v : Date.parse(String(v ?? ""));
  return Number.isFinite(t) ? t : now + 14 * 60_000;
};

/** After a wallet signs in: keep the session here. False when it can't be. */
export async function keepSession(userId: string, wallet: string, s: { accessToken: string; refreshToken: string; expiresAt: unknown }, now = Date.now()): Promise<boolean> {
  if (!canSeal()) return false;
  await storeSession({
    userId,
    wallet,
    refreshSealed: seal(s.refreshToken),
    accessSealed: seal(s.accessToken),
    accessExpires: msOf(s.expiresAt, now),
    at: now,
  });
  return true;
}

/**
 * A usable access token for this person, rotating if needed. Null when
 * there is no live session for this wallet (the tab then signs in itself).
 */
export async function accessFor(userId: string, wallet: string, now = Date.now()): Promise<{ token: string; expiresAt: number } | null> {
  if (!canSeal()) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const s = await loadSession(userId);
    if (!s || !s.active || s.wallet !== wallet) return null;
    const t = Date.now() > now ? Date.now() : now;
    if (s.accessSealed && s.accessExpires - t > 60_000) {
      const token = unseal(s.accessSealed);
      if (token) return { token, expiresAt: s.accessExpires };
    }
    const sealed = await claimRefresh(userId, t);
    if (!sealed) {
      /* Someone else is rotating right now: wait for their result. */
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    const refreshToken = unseal(sealed);
    if (!refreshToken) {
      await lose(userId, "the stored session could not be decrypted (the key changed)", t);
      return null;
    }
    let a: { status: number; body: Record<string, unknown> };
    try {
      a = await jup("POST", "/auth/refresh", { body: { refreshToken } });
    } catch {
      await releaseClaim(userId);
      return null;
    }
    if (a.status === 200 && typeof a.body.accessToken === "string" && typeof a.body.refreshToken === "string") {
      const expiresAt = msOf(a.body.expiresAt, t);
      await saveRotation(userId, { refreshSealed: seal(a.body.refreshToken), accessSealed: seal(a.body.accessToken), accessExpires: expiresAt, at: t });
      return { token: a.body.accessToken, expiresAt };
    }
    if (a.status === 401 || a.status === 403) {
      await lose(userId, `Jupiter ended the session (${a.status})`, t);
      return null;
    }
    /* A 5xx or a rate limit says nothing about the session: try next minute. */
    await releaseClaim(userId);
    return null;
  }
  return null;
}

/** Said once, so a person knows their orders are no longer being booked. */
async function lose(userId: string, why: string, at: number): Promise<void> {
  if (!(await killSession(userId, why, at))) return;
  try {
    await notify({
      userId,
      at,
      kind: "fill",
      title: "Reconnect to keep your orders booked",
      body: "Jupiter still holds and fires your orders, but cipher can no longer see their fills while you are away. Open your orders in cipher to reconnect.",
      refKind: "jupiter_session",
      refId: null,
    });
  } catch {
    /* the session is already marked; the next sign-in revives it */
  }
}

/**
 * The minute job: book what Jupiter did for everyone with a session.
 * cipher: oldest-synced first, 25 people and 30 seconds a minute; past a
 * few hundred live users this moves to its own worker with Jupiter's
 * rate limit in mind (two history reads per person per run).
 */
export async function watchAll(now = Date.now(), limit = 25, budgetMs = 30_000): Promise<{ watched: number; booked: number; failed: number }> {
  const out = { watched: 0, booked: 0, failed: 0 };
  if (!canSeal()) return out;
  const start = Date.now();
  for (const { userId, wallet } of await dueSessions(limit)) {
    if (Date.now() - start > budgetMs) break;
    out.watched++;
    try {
      const jwt = await accessFor(userId, wallet, now);
      if (!jwt) {
        await markSynced(userId, now, "no session");
        continue;
      }
      const r = await sync(userId, wallet, jwt.token);
      if (typeof r.booked === "number") out.booked += r.booked;
      await markSynced(userId, now, typeof r.error === "string" ? r.error : null);
      if (typeof r.error === "string") out.failed++;
    } catch (e) {
      out.failed++;
      await markSynced(userId, now, String((e as Error).message ?? e).slice(0, 300)).catch(() => {});
    }
  }
  return out;
}
