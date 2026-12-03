import { db } from "./client.ts";

/** The sealed Jupiter session per person. Ciphertext only: see seal.ts. */
export interface StoredSession {
  userId: string;
  wallet: string;
  refreshSealed: string;
  accessSealed: string | null;
  accessExpires: number;
  active: boolean;
}

const row = (r: Record<string, unknown>): StoredSession => ({
  userId: String(r.user_id),
  wallet: String(r.wallet),
  refreshSealed: String(r.refresh_sealed),
  accessSealed: r.access_sealed == null ? null : String(r.access_sealed),
  accessExpires: Number(r.access_expires),
  active: Boolean(r.active),
});

/** A fresh sign-in replaces whatever was there, and revives a dead session. */
export async function storeSession(s: { userId: string; wallet: string; refreshSealed: string; accessSealed: string; accessExpires: number; at: number }): Promise<void> {
  await db()`
    insert into jupiter_sessions (user_id, wallet, refresh_sealed, access_sealed, access_expires, refreshing_until, active, last_error, updated_at)
    values (${s.userId}, ${s.wallet}, ${s.refreshSealed}, ${s.accessSealed}, ${s.accessExpires}, 0, true, null, ${s.at})
    on conflict (user_id) do update set
      wallet = excluded.wallet, refresh_sealed = excluded.refresh_sealed,
      access_sealed = excluded.access_sealed, access_expires = excluded.access_expires,
      refreshing_until = 0, active = true, last_error = null, updated_at = excluded.updated_at
  `;
}

export async function loadSession(userId: string): Promise<StoredSession | null> {
  const [r] = await db()`select * from jupiter_sessions where user_id = ${userId}`;
  return r ? row(r) : null;
}

/**
 * Take the right to rotate the refresh token for 20 seconds. Returns the
 * sealed refresh token if this caller won, null if someone else holds it.
 * One row, one conditional update: two callers cannot both win.
 */
export async function claimRefresh(userId: string, now: number): Promise<string | null> {
  const [r] = await db()`
    update jupiter_sessions set refreshing_until = ${now + 20_000}
    where user_id = ${userId} and active and refreshing_until < ${now}
    returning refresh_sealed
  `;
  return r ? String(r.refresh_sealed) : null;
}

export async function saveRotation(userId: string, s: { refreshSealed: string; accessSealed: string; accessExpires: number; at: number }): Promise<void> {
  await db()`
    update jupiter_sessions set refresh_sealed = ${s.refreshSealed}, access_sealed = ${s.accessSealed},
      access_expires = ${s.accessExpires}, refreshing_until = 0, updated_at = ${s.at}
    where user_id = ${userId}
  `;
}

export async function releaseClaim(userId: string): Promise<void> {
  await db()`update jupiter_sessions set refreshing_until = 0 where user_id = ${userId}`;
}

/** Jupiter refused the session: stop using it until the person signs in again. */
export async function killSession(userId: string, why: string, at: number): Promise<boolean> {
  const r = await db()`
    update jupiter_sessions set active = false, last_error = ${why.slice(0, 300)}, refreshing_until = 0, updated_at = ${at}
    where user_id = ${userId} and active returning user_id
  `;
  return r.length > 0;
}

/** The sessions waited on longest first, so no one starves when there are many. */
export async function dueSessions(limit: number): Promise<{ userId: string; wallet: string }[]> {
  const rows = await db()`select user_id, wallet from jupiter_sessions where active order by last_sync asc limit ${limit}`;
  return rows.map((r) => ({ userId: String(r.user_id), wallet: String(r.wallet) }));
}

export async function markSynced(userId: string, at: number, error: string | null): Promise<void> {
  await db()`update jupiter_sessions set last_sync = ${at}, last_error = ${error} where user_id = ${userId}`;
}
