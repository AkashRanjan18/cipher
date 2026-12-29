import { gzipSync } from "node:zlib";
import { readBoard } from "./vendor/launches/board.ts";

/**
 * The Launches page's board, served by the relay (29 Dec 2026).
 *
 * The SAME code the website's own route runs (apps/web/lib/launches/board.ts,
 * imported, not copied): Jupiter's board asked in ten market-cap slices,
 * merged into three lanes of compact rows.
 *
 * WHY HERE. Each open Launches tab reads about 136 KB every 8 seconds. Served
 * by Vercel that is ~60 MB an hour per tab against a 100 GB month on the free
 * plan; served from here it is Oracle's 10 TB month. The website's route
 * stays as the fallback when this is unreachable.
 *
 * Built once per refresh and gzipped once, so a hundred screens asking cost
 * one Jupiter read and one compression, not a hundred.
 *
 * COPIED, NOT IMPORTED: src/vendor/ holds byte-for-byte copies of those five
 * files (apps/web cannot be type-checked from here). test/vendor.test.ts fails
 * the moment a copy drifts; re-copy with the command written in that test.
 */
export class LaunchBoardCache {
  json: Buffer | null = null;
  gz: Buffer | null = null;
  at = 0;
  failures = 0;

  async refresh(): Promise<void> {
    try {
      const board = await readBoard(fetch, Date.now());
      const json = Buffer.from(JSON.stringify(board));
      this.json = json;
      this.gz = gzipSync(json, { level: 6 });
      this.at = Date.now();
      this.failures = 0;
    } catch (e) {
      this.failures++;
      throw e;
    }
  }

  /** Older than this, the board is not served: the website's own route is fresher. */
  fresh(now: number): boolean {
    return this.json !== null && now - this.at < 60_000;
  }
}
