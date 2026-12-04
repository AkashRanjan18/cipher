import { test } from "node:test";
import assert from "node:assert/strict";
import { health, shouldRestart, GRACE_MS, SELF_HEAL_MS, type Signals } from "../src/health.ts";

const T = 50_000_000;
const good = (): Signals => ({
  now: T,
  startedAt: T - 10 * 60_000,
  launches: { healthy: true, lastHeard: T - 5_000, lastLaunch: T - 5_000, redials: 0 },
  helius: { healthy: true, lastHeard: T - 1_000, redials: 0 },
  solUsd: { usd: 140, updatedAt: T - 1_000, streamHealthy: true },
});

test("all three feeds up: ok", () => {
  const h = health(good());
  assert.equal(h.ok, true);
  assert.deepEqual(h.problems, []);
});

test("the 3 Dec freeze is reported, not hidden", () => {
  const s = good();
  s.launches = { healthy: false, lastHeard: T - 34 * 3600_000, lastLaunch: T - 34 * 3600_000, redials: 0 };
  const h = health(s);
  assert.equal(h.ok, false);
  assert.equal(h.launches, false);
  assert.match(h.problems[0], /launch feed down/);
});

test("a SOL price older than 30s makes dollar prices untrustworthy", () => {
  const s = good();
  s.solUsd = { usd: 140, updatedAt: T - 31_000, streamHealthy: false };
  assert.equal(health(s).solUsd, false);
  s.solUsd = { usd: null, updatedAt: 0, streamHealthy: false };
  assert.equal(health(s).solUsd, false);
});

test("a process that just started is given time to connect", () => {
  const s = good();
  s.startedAt = T - GRACE_MS + 1_000;
  s.helius = { healthy: false, lastHeard: 0, redials: 0 };
  assert.equal(health(s).ok, true);
});

test("the last resort fires only after a feed has been down for ten minutes straight", () => {
  const since = new Map<string, number>();
  const s = good();
  s.helius = { healthy: false, lastHeard: 0, redials: 3 };
  assert.equal(shouldRestart(health(s), T, since), null);
  assert.equal(shouldRestart(health(s), T + SELF_HEAL_MS - 1, since), null);
  /* It came back in between: the clock starts again. */
  assert.equal(shouldRestart(health(good()), T + SELF_HEAL_MS, since), null);
  assert.equal(shouldRestart(health(s), T + SELF_HEAL_MS + 1, since), null);
  assert.match(shouldRestart(health(s), T + 2 * SELF_HEAL_MS + 2, since) ?? "", /prices down/);
});
