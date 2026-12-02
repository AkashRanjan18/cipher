/**
 * Part 1, running: prints every launch and graduation as it happens.
 *
 *   npm run launches -w apps/indexer            (runs until Ctrl+C)
 *   npm run launches -w apps/indexer -- 60      (stops after 60 seconds)
 *
 * Nothing here is used by the web app yet. It is the proof that the feed
 * works, and the piece the relay (Part 4) will run.
 */
import { connectLaunches } from "./pumpportal.ts";
import { Board } from "./board.ts";

const seconds = Number(process.argv[2] ?? 0);
const board = new Board();
const started = Date.now();
let launches = 0, graduations = 0;

const feed = connectLaunches(
  (e) => {
    board.apply(e, Date.now());
    const at = new Date().toISOString().slice(11, 19);
    if (e.kind === "launch") {
      launches++;
      console.log(
        `${at}  NEW        ${e.symbol.padEnd(10).slice(0, 10)} mcap ${e.marketCapSol.toFixed(1).padStart(6)} SOL  ` +
          `creator bought ${e.creatorBuySol.toFixed(2)} SOL  ${e.mint}`,
      );
    } else {
      graduations++;
      const row = board.graduated(1)[0]?.row;
      console.log(`${at}  GRADUATED  ${(row?.symbol ?? "?").padEnd(10).slice(0, 10)} -> ${e.venue}  ${e.mint}`);
    }
  },
  (line) => console.log(`[feed] ${line}`),
);

if (seconds > 0) {
  setTimeout(() => {
    const mins = (Date.now() - started) / 60_000;
    console.log(
      `\n${launches} launches and ${graduations} graduations in ${mins.toFixed(1)} min ` +
        `(${(launches / mins).toFixed(1)} launches a minute). Board holds ${board.size}.`,
    );
    feed.close();
    process.exit(0);
  }, seconds * 1000);
}
