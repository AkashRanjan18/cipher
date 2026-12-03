/**
 * Alerts on the person's phone or desktop while cipher is closed: standard
 * Web Push, sent from the server through the browser maker's push service
 * (Google, Apple, Mozilla). Free, no account with anyone, and the content is
 * encrypted to the device: the push service cannot read it.
 *
 * Keys: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
 * Without them nothing is sent and the bell still works.
 *
 * iPhone: Apple delivers web push only to a site added to the Home Screen
 * (iOS 16.4+). Android and desktop browsers need nothing extra.
 */

import webpush from "web-push";
import { db } from "../db/client.ts";

let configured: boolean | null = null;

export function canPush(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://cipherlabs.trade", pub, priv);
  return (configured = true);
}

export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** A subscription as the browser hands it over, checked before it is stored. */
export function parseSubscription(v: unknown): PushSubscriptionJson | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!s || typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 1000) return null;
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return null;
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

export async function subscribe(userId: string, s: PushSubscriptionJson, at: number): Promise<void> {
  await db()`
    insert into notification_channels (user_id, channel, address, linked_at, active)
    values (${userId}, 'push', ${JSON.stringify(s)}, ${at}, true)
    on conflict (user_id, channel, address) do update set active = true, linked_at = excluded.linked_at
  `;
}

export async function unsubscribe(userId: string, endpoint: string): Promise<void> {
  await db()`
    update notification_channels set active = false
    where user_id = ${userId} and channel = 'push' and address like ${`{"endpoint":${JSON.stringify(endpoint)}%`}
  `;
}

/**
 * Send to every device the person turned alerts on for. Never throws: an
 * alert that failed must not undo or retry the thing it is about. A device
 * that is gone for good (404/410) is switched off so it is not tried again.
 */
export async function pushTo(userId: string, n: { title: string; body: string | null; url?: string; tag?: string }): Promise<number> {
  if (!canPush()) return 0;
  let sent = 0;
  try {
    const rows = await db()`select address from notification_channels where user_id = ${userId} and channel = 'push' and active`;
    const payload = JSON.stringify({ title: n.title, body: n.body ?? "", url: n.url ?? "/trade", tag: n.tag });
    for (const r of rows) {
      const address = String(r.address);
      try {
        await webpush.sendNotification(JSON.parse(address), payload, { TTL: 6 * 3600, urgency: "high", timeout: 8000 });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await db()`update notification_channels set active = false where user_id = ${userId} and channel = 'push' and address = ${address}`;
        } else {
          console.error("[cipher] push failed:", code ?? (e as Error).message);
        }
      }
    }
  } catch (e) {
    console.error("[cipher] push lookup failed:", e);
  }
  return sent;
}
