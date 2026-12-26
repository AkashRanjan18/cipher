import { db } from "../db/client.ts";

/**
 * Delete account, the cipher half: the social presence goes, the money
 * record stays.
 *
 * Profile (handle, name, referral code) and follows are removed, so the
 * person disappears from feeds, leaderboards and search. Fills, live fills,
 * orders and "says" are KEPT: they are the audit trail CLAUDE.md requires to
 * be immutable, and other people's copy-trading and referral sums were built
 * on them. With the profile gone nothing links them to a name.
 *
 * The Privy half (the login itself) is done by the route after this, because
 * once it is gone the session that authorised this is gone too.
 */
export async function removeSocial(userId: string): Promise<void> {
  const sql = db();
  await sql`delete from follows where follower_id = ${userId} or followee_id = ${userId}`;
  await sql`delete from profiles where user_id = ${userId}`;
}

/** A bug report. Returns false when the table has not been created yet. */
export async function saveBugReport(r: { userId: string | null; message: string; page: string | null; browser: string | null }): Promise<boolean> {
  try {
    await db()`
      insert into bug_reports (user_id, message, page, browser, at)
      values (${r.userId}, ${r.message}, ${r.page}, ${r.browser}, ${Date.now()})
    `;
    return true;
  } catch (e) {
    if (/bug_reports/.test(String(e))) return false;
    throw e;
  }
}
