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
  likes: number;
  reposts: number;
  comments: number;
  /** Unique viewing sessions: a signed-in person, or one signed-out browser. */
  views: number;
  /** The viewer's own like and repost; false when signed out. */
  liked: boolean;
  reposted: boolean;
  /** In the feed, a repost carries who reposted it and when. */
  repostedBy?: string | null;
  repostAt?: number | null;
}

export interface Comment {
  id: string;
  postId: string;
  handle: string;
  displayName: string | null;
  at: number;
  body: string;
}

export const MAX_COMMENT = 1_000;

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
    likes: Number(r.likes ?? 0),
    reposts: Number(r.reposts ?? 0),
    comments: Number(r.comments ?? 0),
    views: Number(r.views ?? 0),
    liked: r.liked === true,
    reposted: r.reposted === true,
    repostedBy: (r.reposted_by as string | null) ?? null,
    repostAt: r.repost_at == null ? null : Number(r.repost_at),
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
export async function listPosts(q: { mint?: string; handle?: string; limit?: number; viewer?: string | null }): Promise<Post[]> {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const mint = q.mint ?? null;
  const handle = q.handle ?? null;
  const viewer = q.viewer ?? null;
  const rows = await db()`
    select p.*, pr.handle, pr.display_name,
      (select count(*) from post_likes l where l.post_id = p.id)::int as likes,
      (select count(*) from post_reposts r where r.post_id = p.id)::int as reposts,
      (select count(*) from post_comments c where c.post_id = p.id and not c.deleted)::int as comments,
      (select count(*) from post_views v where v.post_id = p.id)::int as views,
      exists(select 1 from post_likes l where l.post_id = p.id and l.user_id = ${viewer}::text) as liked,
      exists(select 1 from post_reposts r where r.post_id = p.id and r.user_id = ${viewer}::text) as reposted
    from posts p join profiles pr on pr.user_id = p.author_id
    where not p.deleted
      and (${mint}::text is null or p.mint = ${mint}::text)
      and (${handle}::text is null or pr.handle = ${handle}::text)
    order by (${handle}::text is not null and p.pinned) desc, p.at desc, p.id desc
    limit ${limit}
  `;
  return rows.map(toPost);
}

/**
 * The everyone feed: posts, and reposts as their own entries at the moment
 * they were reposted ("@bob reposted"), newest first.
 */
export async function postFeed(viewer: string | null, limit = 50): Promise<Post[]> {
  const posts = await listPosts({ viewer, limit });
  const reposts = await db()`
    select p.*, pr.handle, pr.display_name, rp.handle as reposted_by, r0.at as repost_at,
      (select count(*) from post_likes l where l.post_id = p.id)::int as likes,
      (select count(*) from post_reposts r where r.post_id = p.id)::int as reposts,
      (select count(*) from post_comments c where c.post_id = p.id and not c.deleted)::int as comments,
      (select count(*) from post_views v where v.post_id = p.id)::int as views,
      exists(select 1 from post_likes l where l.post_id = p.id and l.user_id = ${viewer}::text) as liked,
      exists(select 1 from post_reposts r where r.post_id = p.id and r.user_id = ${viewer}::text) as reposted
    from post_reposts r0
      join posts p on p.id = r0.post_id and not p.deleted
      join profiles pr on pr.user_id = p.author_id
      join profiles rp on rp.user_id = r0.user_id
    order by r0.at desc
    limit ${limit}
  `;
  return [...posts, ...reposts.map(toPost)]
    .sort((a, b) => (b.repostAt ?? b.at) - (a.repostAt ?? a.at))
    .slice(0, limit);
}

/** Like or unlike; returns whether it is liked now. */
export async function setLike(userId: string, id: string, on: boolean, now = Date.now()): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  if (on) await db()`insert into post_likes (post_id, user_id, at) select ${id}::bigint, ${userId}, ${now} where exists(select 1 from posts where id = ${id}::bigint and not deleted) on conflict do nothing`;
  else await db()`delete from post_likes where post_id = ${id}::bigint and user_id = ${userId}`;
  return on;
}

/** Repost or undo. Your own post cannot be reposted: it is already yours. */
export async function setRepost(userId: string, id: string, on: boolean, now = Date.now()): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  if (on) {
    const rows = await db()`
      insert into post_reposts (post_id, user_id, at)
      select ${id}::bigint, ${userId}, ${now} where exists(select 1 from posts where id = ${id}::bigint and not deleted and author_id <> ${userId})
      on conflict do nothing returning post_id`;
    return rows.length > 0;
  }
  await db()`delete from post_reposts where post_id = ${id}::bigint and user_id = ${userId}`;
  return false;
}

/** Why a comment cannot be posted, in words; null when it can. */
export function refuseComment(raw: string): string | null {
  const body = raw.trim();
  if (!body) return "Write something first.";
  if (body.length > MAX_COMMENT) return `Comments are up to ${MAX_COMMENT.toLocaleString("en-US")} characters.`;
  if (INVITE.test(body)) return "Links into outside group chats can't be posted.";
  return null;
}

function toComment(r: Record<string, unknown>): Comment {
  return {
    id: String(r.id),
    postId: String(r.post_id),
    handle: String(r.handle),
    displayName: (r.display_name as string | null) ?? null,
    at: Number(r.at),
    body: String(r.body),
  };
}

export async function addComment(userId: string, postId: string, raw: string, now = Date.now()): Promise<{ ok: true; comment: Comment } | { ok: false; error: string }> {
  const why = refuseComment(raw);
  if (why) return { ok: false, error: why };
  if (!/^\d+$/.test(postId)) return { ok: false, error: "No such post." };
  const n = (await db()`select count(*)::int as n from post_comments where author_id = ${userId} and at > ${now - 3_600_000}`)[0].n;
  if (Number(n) >= 30) return { ok: false, error: "That's 30 comments this hour. Try again in a little while." };
  const rows = await db()`
    with c as (
      insert into post_comments (post_id, author_id, at, body)
      select ${postId}::bigint, ${userId}, ${now}, ${raw.trim()} where exists(select 1 from posts where id = ${postId}::bigint and not deleted)
      returning *
    )
    select c.*, pr.handle, pr.display_name from c join profiles pr on pr.user_id = c.author_id
  `;
  if (!rows[0]) return { ok: false, error: "That post is gone, or your profile isn't set up yet." };
  return { ok: true, comment: toComment(rows[0]) };
}

/** Oldest first: a conversation reads top to bottom. */
export async function listComments(postId: string): Promise<Comment[]> {
  if (!/^\d+$/.test(postId)) return [];
  const rows = await db()`
    select c.*, pr.handle, pr.display_name from post_comments c join profiles pr on pr.user_id = c.author_id
    where c.post_id = ${postId}::bigint and not c.deleted
    order by c.at, c.id
    limit 200
  `;
  return rows.map(toComment);
}

/** The comment's author, or the post's author, can remove it. */
export async function deleteComment(userId: string, id: string): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  const rows = await db()`
    update post_comments c set deleted = true
    where c.id = ${id}::bigint and (c.author_id = ${userId} or exists(select 1 from posts p where p.id = c.post_id and p.author_id = ${userId}))
    returning c.id`;
  return rows.length > 0;
}

/** Count a view once per post per viewer. Up to 100 posts at a time. */
export async function recordViews(viewer: string, ids: string[], now = Date.now()): Promise<number> {
  const clean = [...new Set(ids.filter((i) => /^\d+$/.test(i)))].slice(0, 100);
  if (!viewer || viewer.length > 80 || clean.length === 0) return 0;
  const rows = await db()`
    insert into post_views (post_id, viewer, at)
    select p.id, ${viewer}, ${now} from posts p where p.id = any(${clean.map(Number)}::bigint[])
    on conflict do nothing returning post_id`;
  return rows.length;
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
