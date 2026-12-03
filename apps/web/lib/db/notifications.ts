import { db } from "./client.ts";
import { pushTo } from "../push/send.ts";

/**
 * What happened while the tab was closed. Written by whatever learns of it
 * (the trigger worker for paper rules, the Jupiter sync for real ones);
 * read by the bell in the header.
 */

export interface Notice {
  id: number;
  at: number;
  kind: string;
  title: string;
  body: string | null;
  refKind: string | null;
  refId: string | null;
  read: boolean;
}

export async function notify(n: { userId: string; at: number; kind: string; title: string; body?: string | null; refKind?: string | null; refId?: string | null }): Promise<void> {
  await db()`
    insert into notifications (user_id, at, kind, title, body, ref_kind, ref_id)
    values (${n.userId}, ${n.at}, ${n.kind}, ${n.title.slice(0, 120)}, ${n.body ? n.body.slice(0, 600) : null}, ${n.refKind ?? null}, ${n.refId ?? null})
  `;
  /* And to their phone, if they turned alerts on. pushTo never throws. */
  await pushTo(n.userId, { title: n.title, body: n.body ?? null, tag: n.refId ?? undefined });
}

export async function notices(userId: string, limit = 30): Promise<{ items: Notice[]; unread: number }> {
  const rows = await db()`
    select id, at, kind, title, body, ref_kind, ref_id, read_at from notifications
    where user_id = ${userId} order by at desc, id desc limit ${limit}
  `;
  const [c] = await db()`select count(*)::int as n from notifications where user_id = ${userId} and read_at is null`;
  return {
    items: rows.map((r) => ({
      id: Number(r.id),
      at: Number(r.at),
      kind: String(r.kind),
      title: String(r.title),
      body: r.body == null ? null : String(r.body),
      refKind: r.ref_kind == null ? null : String(r.ref_kind),
      refId: r.ref_id == null ? null : String(r.ref_id),
      read: r.read_at != null,
    })),
    unread: Number(c?.n ?? 0),
  };
}

export async function markAllRead(userId: string, at: number): Promise<void> {
  await db()`update notifications set read_at = ${at} where user_id = ${userId} and read_at is null`;
}
