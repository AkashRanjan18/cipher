import { db } from "../db/client.ts";

/**
 * POSTS: what a trader writes (31 Dec 2026, the user: "In the profile button
 * we should have a button to post, share our thoughts, share our profits").
 *
 * Cipher's thesis. On fomo a thesis is a note on a coin you hold, stamped with
 * where the coin stood when you wrote it, shown on your profile, on the coin's
 * page and in the feed. A post here is the same idea with one difference: the
 * coin is optional, so a plain thought has somewhere to go too.
 *
 *   body       1-3,000 characters (fomo's limit)
 *   mint       the coin it is about, or null
 *   price/cap  where that coin stood when written, read by the SERVER from
 *              Jupiter. A browser that sent its own "I called it at $40K"
 *              could backdate any call; this is the one figure on a post
 *              that has to be true, so the browser never supplies it.
 *
 * Moderation, the rules fomo publishes: no invite links to outside group
 * chats, and the same text twice within three hours is refused (the cheapest
 * spam there is). Ten posts an hour per person.
 */

export const MAX_BODY = 3_000;
export const PER_HOUR = 10;
const REPEAT_MS = 3 * 3_600_000;

export interface Post {
  id: string;
  handle: string;
  displayName: string | null;
  at: number;
  body: string;
  mint: string | null;
  symbol: string | null;
  priceUsd: number | null;
  capUsd: number | null;
  pinned: boolean;
}

/* Invite links into another group chat. A link to a website, a chart or a
   post on X is fine; a door out of Cipher into a private room is not. */
const INVITE = /(discord\.(gg|com\/invite)|t\.me\/|telegram\.(me|dog)\/|chat\.whatsapp\.com|signal\.group)/i;

/** Why a body cannot be posted, in words; null when it can. Pure, tested. */
export function refuseBody(raw: string): string | null {
  const body = raw.trim();
  if (!body) return "Write something first.";
  if (body.length > MAX_BODY) return `Posts are up to ${MAX_BODY.toLocaleString("en-US")} characters; this is ${body.length.toLocaleString("en-US")}.`;
  if (INVITE.test(body)) return "Links into outside group chats can't be posted.";
  return null;
}

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isMint = (s: unknown): s is string => typeof s === "string" && MINT.test(s);

function toPost(r: Record<string, unknown>): Post {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: String(r.id),
    handle: String(r.handle),
    displayName: (r.display_name as string | null) ?? null,
    at: Number(r.at),
    body: String(r.body),
    mint: (r.mint as string | null) ?? null,
    symbol: (r.symbol as string | null) ?? null,
    priceUsd: n(r.price_usd),
    capUsd: n(r.cap_usd),
    pinned: r.pinned === true,
  };
}

export type CreateResult = { ok: true; post: Post } | { ok: false; error: string };

export async function createPost(
  userId: string,
  input: { body: string; mint: string | null; symbol: string | null; priceUsd: number | null; capUsd: number | null },
  now = Date.now(),
): Promise<CreateResult> {
  const why = refuseBody(input.body);
  if (why) return { ok: false, error: why };
  const body = input.body.trim();

  const recent = await db()`
    select body, at from posts where author_id = ${userId} and not deleted and at > ${now - REPEAT_MS}
  `;
  const lastHour = recent.filter((r) => Number(r.at) > now - 3_600_000).length;
  if (lastHour >= PER_HOUR) {
    return { ok: false, error: `That's ${PER_HOUR} posts this hour. Try again in a little while.` };
  }
  if (recent.some((r) => String(r.body).trim() === body)) {
    return { ok: false, error: "You posted exactly this in the last three hours." };
  }

  const rows = await db()`
    with p as (
      insert into posts (author_id, at, body, mint, symbol, price_usd, cap_usd)
      values (${userId}, ${now}, ${body}, ${input.mint}, ${input.symbol}, ${input.priceUsd}, ${input.capUsd})
      returning *
    )
    select p.*, pr.handle, pr.display_name from p join profiles pr on pr.user_id = p.author_id
  `;
  if (!rows[0]) return { ok: false, error: "Set up your profile handle before posting." };
  return { ok: true, post: toPost(rows[0]) };
}

/** Newest first; a person's pinned post first on their own profile. */
export async function listPosts(q: { mint?: string; handle?: string; limit?: number }): Promise<Post[]> {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const mint = q.mint ?? null;
  const handle = q.handle ?? null;
  const rows = await db()`
    select p.*, pr.handle, pr.display_name
    from posts p join profiles pr on pr.user_id = p.author_id
    where not p.deleted
      and (${mint}::text is null or p.mint = ${mint}::text)
      and (${handle}::text is null or pr.handle = ${handle}::text)
    order by (${handle}::text is not null and p.pinned) desc, p.at desc, p.id desc
    limit ${limit}
  `;
  return rows.map(toPost);
}

/** Only the author can delete or pin, and the WHERE is what enforces it. */
export async function deletePost(userId: string, id: string): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  const rows = await db()`update posts set deleted = true where id = ${id}::bigint and author_id = ${userId} returning id`;
  return rows.length > 0;
}

/** One pinned post per person: pinning one unpins the rest. */
export async function pinPost(userId: string, id: string, pinned: boolean): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  if (pinned) await db()`update posts set pinned = false where author_id = ${userId} and pinned`;
  const rows = await db()`update posts set pinned = ${pinned} where id = ${id}::bigint and author_id = ${userId} and not deleted returning id`;
  return rows.length > 0;
}
