import { test } from "node:test";
import assert from "node:assert/strict";
import { DbTimeout, gate } from "../gate.ts";

const later = <T>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));

test("never more queries in flight than the limit — the rest wait their turn", async () => {
  const g = gate(3, 1_000, () => {});
  let inFlight = 0;
  let peak = 0;
  const q = async (i: number) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await later(10, null);
    inFlight--;
    return i;
  };
  const out = await Promise.all(Array.from({ length: 10 }, (_, i) => g.run(() => q(i))));
  assert.deepEqual(out, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(peak, 3);
  assert.deepEqual(g.load(), { running: 0, waiting: 0 });
});

test("a query that hangs is abandoned at the deadline and the connection is dropped", async () => {
  let dropped = 0;
  const g = gate(1, 30, () => dropped++);
  await assert.rejects(g.run(() => new Promise(() => {})), DbTimeout);
  assert.equal(dropped, 1);
  /* The slot is free again: the next query runs instead of queueing forever. */
  assert.equal(await g.run(() => later(1, "fresh")), "fresh");
});

test("the queries waiting behind a hung one still get their turn", async () => {
  const g = gate(1, 30, () => {});
  const stuck = g.run(() => new Promise(() => {}));
  const next = g.run(() => later(1, "ran"));
  await assert.rejects(stuck, DbTimeout);
  assert.equal(await next, "ran");
});

test("a query that fails releases its slot and passes the error through", async () => {
  let dropped = 0;
  const g = gate(1, 1_000, () => dropped++);
  await assert.rejects(g.run(() => Promise.reject(new Error("syntax"))), /syntax/);
  assert.equal(dropped, 0, "an ordinary error is not a stuck connection");
  assert.equal(await g.run(() => later(1, 2)), 2);
});
