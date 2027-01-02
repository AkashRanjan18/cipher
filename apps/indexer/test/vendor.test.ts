import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * src/vendor/ is a copy of six files from apps/web/lib, so the relay runs
 * the SAME board code as the website (src/launch-board.ts). A copy that
 * drifts serves different coins from the relay than from the fallback.
 *
 * To re-copy, from apps/indexer:
 *   for f in launches/board.ts beads/jupiter.ts beads/rows.ts beads/live-flow.ts beads/curve.ts chain/tokens.ts; do cp ../web/lib/$f src/vendor/$f; done
 */
const FILES = ["launches/board.ts", "beads/jupiter.ts", "beads/rows.ts", "beads/live-flow.ts", "beads/curve.ts", "chain/tokens.ts"];

for (const f of FILES) {
  test(`src/vendor/${f} matches apps/web/lib/${f}`, () => {
    const mine = readFileSync(new URL(`../src/vendor/${f}`, import.meta.url), "utf8");
    const theirs = readFileSync(new URL(`../../web/lib/${f}`, import.meta.url), "utf8");
    assert.equal(mine, theirs, `re-copy ${f}: see the command at the top of this test`);
  });
}
