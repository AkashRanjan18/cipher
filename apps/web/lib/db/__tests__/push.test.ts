/*
 * Alerts leave the server encrypted, reach every device the person turned
 * on, and a device the push service says is gone (410) is switched off.
 * A local HTTP server stands in for Google's/Apple's push service.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import webpush from "web-push";
import { database } from "./harness.ts";
import { notify } from "../notifications.ts";
import { parseSubscription } from "../../push/send.ts";

const vapid = webpush.generateVAPIDKeys();
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;

function device(endpoint: string) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return JSON.stringify({ endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } });
}

test("a notification is pushed, encrypted, and a gone device is switched off", async () => {
  const h = await database();
  /*
   * Only the network hop is replaced: the request is built by web-push's
   * own generateRequestDetails, so the encryption and VAPID signing are real.
   */
  const got: { path: string; body: Buffer; enc: string | undefined; auth: string | undefined }[] = [];
  const realSend = webpush.sendNotification;
  webpush.sendNotification = (async (sub: webpush.PushSubscription, payload?: string | Buffer | null, opts?: webpush.RequestOptions) => {
    const d = webpush.generateRequestDetails(sub, payload ?? undefined, opts);
    const path = new URL(d.endpoint).pathname;
    got.push({ path, body: Buffer.from(d.body ?? ""), enc: d.headers["Content-Encoding"] as string | undefined, auth: d.headers.Authorization as string | undefined });
    if (path === "/gone") throw new webpush.WebPushError("Gone", 410, {}, "", d.endpoint);
    return { statusCode: 201, body: "", headers: {} };
  }) as typeof webpush.sendNotification;
  try {
    for (const p of ["/phone", "/gone"]) {
      await h.pg.query("insert into notification_channels (user_id, channel, address, linked_at) values ($1, 'push', $2, 1)", ["did:u", device(`https://push.example${p}`)]);
    }
    await notify({ userId: "did:u", at: 1, kind: "stop", title: "Stop loss fired on Bonk", body: "Jupiter sold Bonk." });

    assert.deepEqual(got.map((g) => g.path).sort(), ["/gone", "/phone"]);
    const phone = got.find((g) => g.path === "/phone")!;
    assert.equal(phone.enc, "aes128gcm");
    assert.match(phone.auth ?? "", /^vapid t=/, "signed with cipher's VAPID key");
    assert.ok(!phone.body.toString("latin1").includes("Bonk"), "the push service cannot read the alert");

    const rows = await h.pg.query<{ address: string; active: boolean }>("select address, active from notification_channels");
    const active = Object.fromEntries(rows.rows.map((r) => [JSON.parse(r.address).endpoint.split("/").pop(), r.active]));
    assert.deepEqual(active, { gone: false, phone: true });

    /* The second alert goes only to the device that is still there. */
    got.length = 0;
    await notify({ userId: "did:u", at: 2, kind: "limit", title: "Limit buy filled: Bonk", body: null });
    assert.deepEqual(got.map((g) => g.path), ["/phone"]);
  } finally {
    webpush.sendNotification = realSend;
    await h.close();
  }
});

test("only a well-formed https subscription is accepted from a browser", () => {
  assert.ok(parseSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "a", auth: "b" } }));
  assert.equal(parseSubscription({ endpoint: "http://evil.test/x", keys: { p256dh: "a", auth: "b" } }), null);
  assert.equal(parseSubscription({ endpoint: "https://x" }), null);
  assert.equal(parseSubscription(null), null);
});
