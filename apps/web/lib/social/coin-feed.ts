import { db } from "../db/client.ts";
import { toPublicTrade, type PublicTrade } from "./profiles.ts";

/**
 * Every public cipher fill in ONE coin, newest first — the terminal's Thesis
 * tab, its Following column and its trader marks on the chart (21 Dec 2026).
 *
 * The same rows, through the same toPublicTrade(), as the feed: a trader who
 * hides amounts is hidden here too, because the hiding happens in that one
 * function on the server and nowhere else.
 *
 * `followedBy` narrows to people that user follows. `following` on each row
 * says whether the viewer follows its author, so the tab can show Follow or
 * Following without a second request.
 */
export async function coinFeed(
  mint: string,
  viewer: string | null,
  followedOnly: boolean,
  limit = 300,
): Promise<(PublicTrade & { following: boolean })[]> {
  const rows = (await db()`
    select f.*, p.handle, p.display_name, p.hide_amounts,
      exists(select 1 from follows w where w.follower_id = ${viewer}::text and w.followee_id = f.user_id) as following
    from fills f join profiles p on p.user_id = f.user_id
    where f.mint = ${mint}
      and (${followedOnly}::boolean = false
           or exists(select 1 from follows w where w.follower_id = ${viewer}::text and w.followee_id = f.user_id))
    order by f.ts desc, f.id desc
    limit ${limit}
  `) as Record<string, unknown>[];
  return rows.map((r) => ({ ...toPublicTrade(r), following: r.following === true }));
}
