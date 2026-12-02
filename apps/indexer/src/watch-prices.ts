/**
 * Part 2, running: every new token, priced live from its own curve.
 *
 *   npm run prices -w apps/indexer -- 180     (watch for 180 seconds)
 *
 * Every 15 seconds it reads the same curves straight from the chain and
 * compares them with what the live stream says. That comparison is the
 * test: a live price that disagrees with the chain, or lags it, fails here
 * before it ever reaches a screen.
 */
import { readFileSync } from "node:fs";
import { connectLaunches } from "./pumpportal.ts";
import { connectHelius } from "./helius.ts";
import { Board } from "./board.ts";
import { LivePrices } from "./live-prices.ts";
import { decodeCurve } from "./curve.ts";

/* The key lives in the web app's .env.local, which git ignores. */
function heliusKey(): string {
  if (process.env.HELIUS_API_KEY) return process.env.HELIUS_API_KEY;
  const env = readFileSync(new URL("../../web/.env.local", import.meta.url), "utf8");
  const line = env.split(/\r?\n/).find((l) => l.startsWith("HELIUS_API_KEY="));
  if (!line) throw new Error("HELIUS_API_KEY is not in apps/web/.env.local");
  return line.slice("HELIUS_API_KEY=".length).trim();
}

const key = heliusKey();
const seconds = Number(process.argv[2] ?? 120);
const board = new Board();
const log = (l: string) => console.log(`[helius] ${l}`);
const watcher = connectHelius(key, (u) => prices.onCurve(u.account, u.data, u.slot), log);
const prices = new LivePrices(watcher);
const started = Date.now();

connectLaunches((e) => {
  board.apply(e, Date.now());
  prices.apply(e);
}, (l) => console.log(`[feed] ${l}`));

/* Follow the screen: watch the newest 250 only. */
setInterval(() => prices.keep(board.fresh(250).map((r) => r.mint)), 10_000);

const diffs: number[] = [];
let checked = 0, behind = 0, ahead = 0;

async function check(): Promise<void> {
  const pairs = prices.curves().slice(0, 100);
  if (pairs.length === 0) return;
  const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${key}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "getMultipleAccounts",
      params: [pairs.map(([, c]) => c), { encoding: "base64", commitment: "processed" }],
    }),
  });
  const j: any = await res.json();
  const chainSlot: number = j.result?.context?.slot ?? 0;
  j.result?.value?.forEach((acc: any, i: number) => {
    if (!acc) return;
    const chain = decodeCurve(Buffer.from(acc.data[0], "base64"));
    const live = prices.get(pairs[i][0]);
    if (!chain || !live || live.updates === 0) return;
    checked++;
    /* The stream can be AHEAD of a read: it saw a later slot already. */
    if (live.slot > chainSlot) { ahead++; return; }
    const d = Math.abs(live.priceSol / chain.priceSol - 1);
    diffs.push(d);
    if (d > 0.001) behind++;
  });
}
setInterval(() => void check(), 15_000);

setInterval(() => {
  const live = prices.all().filter((p) => p.updates > 0);
  const top = live.sort((a, b) => b.updates - a.updates).slice(0, 5);
  const at = new Date().toISOString().slice(11, 19);
  const rows = top.map((p) => {
    const sym = board.fresh(500).find((r) => r.mint === p.mint)?.symbol ?? p.mint.slice(0, 6);
    return `${sym.slice(0, 8)} ${p.marketCapSol.toFixed(0)} SOL (${p.updates} moves)`;
  });
  console.log(`${at}  watching ${watcher.watching}, priced live ${live.length}. Busiest: ${rows.join(" | ")}`);
}, 20_000);

setTimeout(() => {
  const mins = (Date.now() - started) / 60_000;
  const all = prices.all();
  const moves = all.reduce((s, p) => s + p.updates, 0);
  diffs.sort((a, b) => a - b);
  const pct = (q: number) => diffs.length ? (diffs[Math.min(diffs.length - 1, Math.floor(q * diffs.length))] * 100).toFixed(3) : "-";
  console.log(`\nIn ${mins.toFixed(1)} min: ${board.size} launches, ${moves} live price moves (${(moves / mins / 60).toFixed(1)} a second).`);
  console.log(`Checked against the chain ${checked} times: ${checked - behind - ahead} identical, ${ahead} where live was already ahead, ${behind} off by more than 0.1%.`);
  console.log(`Difference live vs chain: median ${pct(0.5)}%, 90th percentile ${pct(0.9)}%.`);
  console.log(`Data received: ${(watcher.bytes / 1e6).toFixed(2)} MB (${((watcher.bytes / 1e6) / mins * 60 * 24 * 30 / 1000).toFixed(1)} GB a month at this rate).`);
  watcher.close();
  process.exit(0);
}, seconds * 1000);
