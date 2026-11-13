import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fresh, forget } from "../fresh.ts";

afterEach(() => forget());

test("inside the window the stored answer is served and nothing is fetched", async () => {
  let calls = 0;
  let clock = 1_000;
  const load = async () => ++calls;
  assert.equal(await fresh("k", 5_000, load, () => clock), 1);
  clock += 4_999;
  assert.equal(await fresh("k", 5_000, load, () => clock), 1);
  assert.equal(calls, 1);
});

test("past the window the OLD answer is never served — the caller waits for a new one", async () => {
  /* The whole reason this file exists. Next's fetch cache returned the old
     value here and refreshed behind the caller; forty days idle, forty days
     stale. */
  let clock = 1_000;
  let price = 104.37;
  const load = async () => price;
  assert.equal(await fresh("sol", 5_000, load, () => clock), 104.37);
  clock += 40 * 86_400_000;
  price = 80.57;
  assert.equal(await fresh("sol", 5_000, load, () => clock), 80.57);
});

test("callers arriving together share one request", async () => {
  let calls = 0;
  let release: (v: number) => void = () => {};
  const load = () =>
    new Promise<number>((resolve) => {
      calls++;
      release = resolve;
    });
  const a = fresh("k", 5_000, load);
  const b = fresh("k", 5_000, load);
  release(7);
  assert.deepEqual(await Promise.all([a, b]), [7, 7]);
  assert.equal(calls, 1);
});

test("a failed load is not kept: the next caller tries again", async () => {
  let calls = 0;
  const load = async () => {
    calls++;
    if (calls === 1) throw new Error("upstream down");
    return "ok";
  };
  await assert.rejects(fresh("k", 5_000, load), /upstream down/);
  assert.equal(await fresh("k", 5_000, load), "ok");
});

test("a window of zero is never kept", async () => {
  let calls = 0;
  const load = async () => ++calls;
  await fresh("k", 0, load);
  await fresh("k", 0, load);
  assert.equal(calls, 2);
});

test("different keys do not answer for each other", async () => {
  assert.equal(await fresh("a", 5_000, async () => "A"), "A");
  assert.equal(await fresh("b", 5_000, async () => "B"), "B");
});
