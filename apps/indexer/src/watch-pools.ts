/**
 * Part 3, running: graduated tokens priced live from their PumpSwap pools.
 *
 *   npm run pools -w apps/indexer -- 180
 *
 * Watches the ten busy tokens raced against fomo this morning, plus every
 * token that graduates while it runs. Every 15 seconds it compares each
 * price with Jupiter's, which is the independent check: two different
 * systems reading the same market should agree.
 */
import { readFileSync } from "node:fs";
import { connectHelius } from "./helius.ts";
import { connectLaunches } from "./pumpportal.ts";
import { PoolPrices } from "./pool-prices.ts";
import { poolFor, WSOL } from "./pumpswap.ts";
import { TOKENS } from "./race-tokens.ts";

function env(name: string): string {
  if (process.env[name]) return process.env[name]!;
  const text = readFileSync(new URL("../../web/.env.local", import.meta.url), "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is not in apps/web/.env.local`);
  return line.slice(name.length + 1).trim();
}

const key = env("HELIUS_API_KEY");
const seconds = Number(process.argv[2] ?? 120);
const started = Date.now();
const symbolOf = new Map(TOKENS.map((t) => [t.mint, t.symbol]));
let trades = 0;

const watcher = connectHelius(key, (u) => {
  if (pools.onAccount(u.account, u.data, u.slot)) trades++;
}, (l) => console.log(`[helius] ${l}`));
const pools = new PoolPrices(watcher, key);

for (const t of TOKENS) {
  if (poolFor(t.mint) !== t.pool) console.log(`!! ${t.symbol}: formula gave a different pool than the known one`);
  const ok = await pools.add(t.mint, t.pool);
  if (!ok) console.log(`!! ${t.symbol}: not a SOL pool on PumpSwap`);
}
console.log(`watching ${pools.size} pools`);

connectLaunches(async (e) => {
  if (e.kind !== "graduation") return;
  /* The pool is created in the same transaction as the graduation; give the
     chain a moment to show it at processed. */
  await new Promise((r) => setTimeout(r, 2000));
  const ok = await pools.add(e.mint);
  console.log(`${new Date().toISOString().slice(11, 19)}  GRADUATED ${e.mint} -> ${ok ? "priced live from its pool" : "no PumpSwap SOL pool found"}`);
}, (l) => console.log(`[feed] ${l}`));

/* Independent check against Jupiter, in SOL so the dollar rate cancels out. */
const diffs: number[] = [];
async function check(): Promise<void> {
  const priced = pools.all();
  if (priced.length === 0) return;
  const ids = [WSOL, ...priced.map((p) => p.mint)].join(",");
  const res = await fetch(`https://api.jup.ag/price/v3?ids=${ids}`, { headers: { "x-api-key": env("JUPITER_API_KEY") } });
  const j: any = await res.json();
  const sol = j[WSOL]?.usdPrice;
  if (!sol) return;
  for (const p of priced) {
    const usd = j[p.mint]?.usdPrice;
    if (!usd) continue;
    diffs.push(Math.abs(p.priceSol / (usd / sol) - 1));
  }
}
setInterval(() => void check(), 15_000);

setInterval(() => {
  const rows = pools.all().sort((a, b) => b.trades - a.trades).slice(0, 6)
    .map((p) => `${(symbolOf.get(p.mint) ?? p.mint.slice(0, 6)).slice(0, 8)} ${p.priceSol.toExponential(4)} (${p.trades})`);
  console.log(`${new Date().toISOString().slice(11, 19)}  ${trades} trades so far. ${rows.join(" | ")}`);
}, 20_000);

setTimeout(() => {
  const mins = (Date.now() - started) / 60_000;
  diffs.sort((a, b) => a - b);
  const q = (x: number) => diffs.length ? (diffs[Math.min(diffs.length - 1, Math.floor(x * diffs.length))] * 100).toFixed(2) : "-";
  const all = pools.all();
  console.log(`\nIn ${mins.toFixed(1)} min: ${trades} live price changes across ${all.length} of ${pools.size} pools (${(trades / mins / 60).toFixed(1)} a second).`);
  console.log(`Against Jupiter (${diffs.length} checks): median ${q(0.5)}% apart, 90th percentile ${q(0.9)}%.`);
  console.log(`Data: ${(watcher.bytes / 1e6).toFixed(2)} MB (${((watcher.bytes / 1e6) / mins * 60 * 24 * 30 / 1000).toFixed(1)} GB a month at this rate, ~${Math.round((watcher.bytes / 1e5) * 2 / mins * 60 * 24 * 30 / 1000)}k credits).`);
  watcher.close();
  process.exit(0);
}, seconds * 1000);
