/**
 * Records, once a second for every raced token: the price ON CHAIN (the
 * truth), and the price cipher's production /api/prices hands the screen.
 *
 *   node --experimental-strip-types scripts/data-race/record.ts <minutes> <outfile>
 *
 * THE TRUTH IS READ FROM THE POOL, not from anybody's API. A PumpSwap pool
 * holds two vaults; price in SOL is SOL vault / token vault. Read at
 * `processed`, the earliest moment a trade is visible to anyone. In dollars it
 * is multiplied by Binance's SOLUSDT, which is neither cipher's source nor
 * fomo's, so neither side is graded against itself.
 *
 * fomo is recorded separately, from its own screen in the browser
 * (fomo-sampler.js), on the same machine and therefore the same clock.
 */
import { appendFileSync } from "node:fs";
import { TOKENS } from "./tokens.ts";

const RPC = process.env.RACE_RPC ?? "https://api.mainnet-beta.solana.com";
const CIPHER = process.env.RACE_CIPHER ?? "https://cipher-eosin-beta.vercel.app";
const minutes = Number(process.argv[2] ?? 15);
const out = process.argv[3] ?? "race.jsonl";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes: Uint8Array): string {
  let n = BigInt(0);
  for (const x of bytes) n = n * BigInt(256) + BigInt(x);
  let s = "";
  while (n > BigInt(0)) {
    s = B58[Number(n % BigInt(58))] + s;
    n /= BigInt(58);
  }
  for (const x of bytes) {
    if (x) break;
    s = "1" + s;
  }
  return s;
}

async function rpc(method: string, params: unknown[]): Promise<any> {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

const raw = (acc: any) => Buffer.from(acc.data[0], "base64");
const u64 = (d: Buffer, at: number) => Number(d.readBigUInt64LE(at));

/* Pool layout, confirmed against a live pool on 2 Dec 2026: base mint at 43,
   quote mint at 75, base vault at 139, quote vault at 171. */
async function setup() {
  const pools = (await rpc("getMultipleAccounts", [TOKENS.map((t) => t.pool), { encoding: "base64" }])).value;
  const legs = TOKENS.map((t, i) => {
    const d = raw(pools[i]);
    const base = b58(d.subarray(43, 75));
    const quote = b58(d.subarray(75, 107));
    if (base !== t.mint || quote !== "So11111111111111111111111111111111111111112") {
      throw new Error(`${t.symbol}: pool is not ${t.mint}/SOL (got ${base}/${quote})`);
    }
    return { ...t, baseVault: b58(d.subarray(139, 171)), quoteVault: b58(d.subarray(171, 203)) };
  });
  const mints = (await rpc("getMultipleAccounts", [TOKENS.map((t) => t.mint), { encoding: "base64" }])).value;
  return legs.map((l, i) => ({ ...l, decimals: raw(mints[i])[44] }));
}

async function solUsd(): Promise<number | null> {
  for (const host of ["https://api.binance.com", "https://data-api.binance.vision"]) {
    try {
      const r = await fetch(`${host}/api/v3/ticker/price?symbol=SOLUSDT`);
      if (r.ok) return Number((await r.json()).price);
    } catch {}
  }
  return null;
}

const legs = await setup();
console.log("decimals", legs.map((l) => `${l.symbol}:${l.decimals}`).join(" "));
const vaults = legs.flatMap((l) => [l.baseVault, l.quoteVault]);
const mintList = legs.map((l) => l.mint).join(",");
const write = (o: object) => appendFileSync(out, JSON.stringify(o) + "\n");

const end = Date.now() + minutes * 60_000;
let n = 0;
while (Date.now() < end) {
  const started = Date.now();
  await Promise.all([
    (async () => {
      try {
        const [r, sol] = await Promise.all([
          rpc("getMultipleAccounts", [vaults, { encoding: "base64", commitment: "processed" }]),
          solUsd(),
        ]);
        const t = Date.now();
        if (sol == null) return;
        write({ t, src: "sol", usd: sol });
        legs.forEach((l, i) => {
          const tokens = u64(raw(r.value[2 * i]), 64) / 10 ** l.decimals;
          const sols = u64(raw(r.value[2 * i + 1]), 64) / 1e9;
          /* Raw vault balances, because the price is NOT their ratio: trades
             on these pools execute well above it (17% on BAG, 2 Dec 2026).
             score.ts takes the price from the CHANGE between two readings,
             which is what the last trade actually paid. */
          write({ t, src: "chain", sym: l.symbol, q: sols, b: tokens, sol, slot: r.context.slot });
        });
      } catch (e) {
        console.error("chain", (e as Error).message);
      }
    })(),
    (async () => {
      try {
        const r = await fetch(`${CIPHER}/api/prices?mints=${mintList}`, { cache: "no-store" });
        const j = await r.json();
        const t = Date.now();
        for (const l of legs) {
          const p = j.prices?.[l.mint]?.usd;
          if (p) write({ t, src: "cipher", sym: l.symbol, usd: p });
        }
      } catch (e) {
        console.error("cipher", (e as Error).message);
      }
    })(),
  ]);
  if (++n % 60 === 0) console.log(`${n}s recorded`);
  await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - started))));
}
console.log("done", out);
