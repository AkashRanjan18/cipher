import { test } from "node:test";
import assert from "node:assert/strict";
import { keep } from "../src/keeper.ts";

/* A socket we drive by hand, and a clock we move by hand. */
class Fake {
  static all: Fake[] = [];
  readyState = 0;
  sent: string[] = [];
  closedByUs = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    Fake.all.push(this);
  }
  send(t: string) {
    this.sent.push(t);
  }
  close() {
    this.closedByUs = true;
    this.readyState = 3;
  }
  /* What the server does. */
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  say(t: string) {
    this.onmessage?.({ data: t });
  }
  hangUp(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

function rig(extra: Partial<Parameters<typeof keep>[0]> = {}) {
  Fake.all = [];
  let t = 1_000_000;
  const got: string[] = [];
  const k = keep({
    name: "t",
    url: "wss://x",
    onOpen: (send) => send("subscribe"),
    onMessage: (m) => got.push(m),
    silentMs: 60_000,
    connectMs: 15_000,
    WebSocketImpl: Fake as never,
    now: () => t,
    checkEveryMs: 1e9,
    ...extra,
  });
  return { k, got, advance: (ms: number) => (t += ms), sock: () => Fake.all[Fake.all.length - 1] };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("subscribes on every open and passes messages through", () => {
  const { k, got, sock } = rig();
  sock().open();
  assert.deepEqual(sock().sent, ["subscribe"]);
  sock().say("hello");
  assert.deepEqual(got, ["hello"]);
  assert.equal(k.healthy, true);
  k.close();
});

test("a dial stuck in CONNECTING is dropped and redialled — the 3 Dec freeze", async () => {
  const { k, advance, sock } = rig();
  const first = sock();
  advance(16_000);
  k.check();
  assert.equal(first.closedByUs, true);
  assert.equal(first.onclose, null, "the dead socket can no longer trigger a second dial");
  await wait(1_100);
  assert.equal(Fake.all.length, 2);
  k.close();
});

test("an open line that goes silent is dropped and redialled", async () => {
  const { k, advance, sock } = rig();
  sock().open();
  sock().say("x");
  advance(59_000);
  k.check();
  assert.equal(Fake.all.length, 1, "not yet silent");
  advance(2_000);
  k.check();
  assert.equal(k.healthy, false);
  assert.equal(Fake.all[0].closedByUs, true);
  await wait(1_100);
  assert.equal(Fake.all.length, 2);
  sock().open();
  assert.deepEqual(sock().sent, ["subscribe"], "resubscribed on the new line");
  k.close();
});

test("a close from the server redials once, never twice", async () => {
  const { k, sock } = rig();
  sock().open();
  sock().hangUp();
  sock().hangUp(); // a late duplicate close
  await wait(1_100);
  assert.equal(Fake.all.length, 2);
  assert.equal(k.redials, 1);
  k.close();
});

test("a server that accepts and drops at once is not redialled every second", async () => {
  const { k, sock } = rig();
  sock().open();
  sock().hangUp(); // 1s
  await wait(1_050);
  sock().open();
  sock().hangUp(); // 2s: the backoff only resets once a message arrives
  await wait(1_100);
  assert.equal(Fake.all.length, 2, "still waiting out the doubled backoff");
  await wait(1_000);
  assert.equal(Fake.all.length, 3);
  k.close();
});

test("a quiet feed is pinged, and the answer keeps it alive", () => {
  const { k, advance, sock } = rig({ ping: { everyMs: 30_000, text: () => "ping" } });
  sock().open();
  advance(31_000);
  k.check();
  assert.deepEqual(sock().sent, ["subscribe", "ping"]);
  sock().say("pong");
  advance(40_000);
  k.check();
  assert.equal(Fake.all.length, 1);
  k.close();
});

test("a handler that throws does not take the line down", () => {
  const { k, sock } = rig({ onMessage: () => { throw new Error("bad"); } });
  sock().open();
  sock().say("x");
  assert.equal(k.healthy, true);
  k.close();
});

test("after close, nothing dials again", async () => {
  const { k, sock } = rig();
  sock().open();
  k.close();
  sock().hangUp();
  await wait(1_100);
  assert.equal(Fake.all.length, 1);
});
