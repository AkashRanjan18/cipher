/**
 * The chain's side of the screen race: every trade on the raced tokens, logged
 * with the laptop's clock the moment Helius reports it.
 *
 *   node --experimental-strip-types src/race-truth.ts <minutes> <out.jsonl> <mint> [<mint>...]
 *
 * Its own Helius connection from this machine, not the relay's: the relay is
 * one of the things being raced, so it cannot also be the clock. The screens
 * are sampled in Chrome on the same machine, so every timestamp in the race is
 * one clock.
 *
 * A line per trade: {t, m, sol, usd, slot}. The price is the trade's own price
 * (vault deltas), the same definition the relay uses; that makes cipher's
 * ACCURACY against this circular by design, so accuracy is also checked
 * against fomo and Axiom. The TIMING is not circular: the relay's copy has to
 * cross Hyderabad, Vercel's page and the browser to reach the screen.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { connectHelius, rpc } from "./helius.ts";
import { connectSolUsd } from "./sol-usd.ts";
import { LivePrices } from "./live-prices.ts";
import { PoolPrices } from "./pool-prices.ts";

const [minutesArg, out, ...mints] = process.argv.slice(2);
if (!out || mints.length === 0) throw new Error("usage: race-truth.ts <minutes> <out.jsonl> <mint>...");

const key = readFileSync(new URL("../../web/.env.local", import.meta.url), "utf8")
  .split(/\r?\n/).find((l) => l.startsWith("HELIUS_API_KEY="))!.slice(15).trim();

const sol = connectSolUsd();
const write = (o: object) => appendFileSync(out, JSON.stringify(o) + "\n");
const log = (sol: number, m: string, slot: number) => {
  const usd = sol * (solUsd() ?? NaN);
  write({ t: Date.now(), m, sol, usd, slot });
};
const solUsd = () => sol.usd;

const watcher = connectHelius(key, (u) => {
  const c = curves.onCurve(u.account, u.data, u.slot);
  if (c) return log(c.priceSol, c.mint, c.slot);
  const p = pools.onAccount(u.account, u.data, u.slot);
  if (p) log(p.priceSol, p.mint, p.slot);
}, (l) => console.log(`[helius] ${l}`));
const curves = new LivePrices(watcher);
const pools = new PoolPrices(watcher, key);

async function readAccount(account: string) {
  const r = await rpc(key, "getMultipleAccounts", [[account], { encoding: "base64", commitment: "processed" }]);
  const a = r.value?.[0];
  return a ? { data: Buffer.from(a.data[0], "base64"), slot: r.context.slot as number } : null;
}

for (const m of mints) {
  if (await curves.track(m, readAccount)) console.log(`${m}: bonding curve`);
  else if (await pools.add(m)) console.log(`${m}: PumpSwap pool`);
  else console.log(`${m}: NOT FOUND (not Pump.fun or PumpSwap)`);
}

setTimeout(() => {
  watcher.close();
  sol.close();
  process.exit(0);
}, Number(minutesArg) * 60_000);
