/**
 * Part 4: the relay. One process that listens to the chain and pushes
 * prices to every open cipher screen.
 *
 *   npm run relay -w apps/indexer            (port 8787, or PORT)
 *
 * WHY ONE PROCESS IN THE MIDDLE. The browser cannot hold the Helius key, and
 * a hundred browsers each opening their own chain connection would cost a
 * hundred times as much for the same numbers. Here one connection watches
 * each token once, however many people have it open.
 *
 * WHAT A SCREEN GETS
 *   GET /prices?mints=a,b,c   a stream (Server-Sent Events): the current price
 *                             of each mint at once, then every change as it
 *                             lands. A mint cipher was not watching is picked
 *                             up on request: its curve if it is still on
 *                             Pump.fun, its PumpSwap pool if it graduated.
 *   GET /board                the New and Graduated lists, with live prices
 *   GET /health               counts, for checking it is alive
 *
 * Server-Sent Events rather than a websocket because Node serves them with
 * nothing installed and the browser reconnects them by itself; prices only
 * ever flow one way.
 *
 * cipher: one process, in memory. Two relays would each watch everything
 * once; the upgrade past one machine is a shared bus (Redis), not a rewrite.
 */
import { createServer, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { connectHelius, rpc, readMany } from "./helius.ts";
import { connectLaunches } from "./pumpportal.ts";
import { connectSolUsd } from "./sol-usd.ts";
import { Board } from "./board.ts";
import { LivePrices } from "./live-prices.ts";
import { PoolPrices } from "./pool-prices.ts";

function env(name: string): string {
  if (process.env[name]) return process.env[name]!;
  const text = readFileSync(new URL("../../web/.env.local", import.meta.url), "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is not set`);
  return line.slice(name.length + 1).trim();
}

const PORT = Number(process.env.PORT ?? 8787);
const NEW_WATCHED = 40;        // newest launches priced live (100 measured at ~1.9M credits a month)
const GRADUATED_WATCHED = 20;  // most recent graduations priced live
const MAX_PER_SCREEN = 60;     // matches sol-prices.tsx's MAX_MINTS
const FLUSH_MS = 50;

const key = env("HELIUS_API_KEY");
const log = (l: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${l}`);
const sol = connectSolUsd(log);
const board = new Board();

/* ---- what is known: the latest price of every watched mint, in SOL ---- */
const latest = new Map<string, { sol: number; slot: number }>();

const watcher = connectHelius(key, (u) => {
  const c = curves.onCurve(u.account, u.data, u.slot);
  if (c) return publish(c.mint, c.priceSol, c.slot);
  const p = pools.onAccount(u.account, u.data, u.slot);
  if (p) publish(p.mint, p.priceSol, p.slot);
}, (l) => log(`[helius] ${l}`));
const curves = new LivePrices(watcher);
const pools = new PoolPrices(watcher, key);

const recentGraduations: string[] = [];
connectLaunches((e) => {
  board.apply(e, Date.now());
  curves.apply(e);
  if (e.kind === "launch") {
    const p = curves.get(e.mint);
    if (p) publish(e.mint, p.priceSol, p.slot);
    return;
  }
  recentGraduations.unshift(e.mint);
  recentGraduations.length = Math.min(recentGraduations.length, GRADUATED_WATCHED);
  /* The pool is made in the graduation's own transaction; give it a moment. */
  setTimeout(() => void follow(e.mint), 2000);
}, (l) => log(`[feed] ${l}`));

/* ---- screens ---- */
interface Screen {
  res: ServerResponse;
  mints: Set<string>;
  queue: Map<string, { m: string; usd: number; sol: number; slot: number }>;
  solUsdSent: number | null;
}
const screens = new Set<Screen>();

function publish(mint: string, priceSol: number, slot: number): void {
  const prev = latest.get(mint);
  if (prev && slot < prev.slot) return;
  latest.set(mint, { sol: priceSol, slot });
  for (const s of screens) if (s.mints.has(mint)) enqueue(s, mint);
}

function enqueue(s: Screen, mint: string): void {
  const p = latest.get(mint);
  const usd = sol.usd;
  if (!p || !usd) return;
  s.queue.set(mint, { m: mint, usd: p.sol * usd, sol: p.sol, slot: p.slot });
}

/* Batched every 50ms: a busy token can change several times in that window
   and only the newest is worth sending. */
setInterval(() => {
  for (const s of screens) {
    if (s.queue.size === 0) continue;
    s.res.write(`data: ${JSON.stringify([...s.queue.values()])}\n\n`);
    s.queue.clear();
  }
}, FLUSH_MS);

/* SOL's own price moves even when a token does not trade; re-send the
   dollar figures when it moves by more than 0.02%. Also keeps the line open. */
setInterval(() => {
  const usd = sol.usd;
  for (const s of screens) {
    /* No SOL rate when the screen connected (the relay had just started):
       nothing could be priced in dollars then, so send everything now. */
    if (usd && (!s.solUsdSent || Math.abs(usd / s.solUsdSent - 1) > 0.0002)) {
      for (const m of s.mints) enqueue(s, m);
      s.solUsdSent = usd;
    }
    s.res.write(": ping\n\n");
  }
}, 2000);

/* ---- following tokens on request ---- */
const notOurs = new Map<string, number>(); // mint -> when we found no curve or pool
const following = new Map<string, Promise<void>>();

async function readAccount(account: string) {
  const r = await rpc(key, "getMultipleAccounts", [[account], { encoding: "base64", commitment: "processed" }]);
  const a = r.value?.[0];
  return a ? { data: Buffer.from(a.data[0], "base64"), slot: r.context.slot as number } : null;
}

function follow(mint: string): Promise<void> {
  if (curves.has(mint) || pools.has(mint)) return Promise.resolve();
  if ((notOurs.get(mint) ?? 0) > Date.now() - 10 * 60_000) return Promise.resolve();
  const busy = following.get(mint);
  if (busy) return busy;
  const job = (async () => {
    try {
      if (await curves.track(mint, readAccount)) {
        const p = curves.get(mint)!;
        return publish(mint, p.priceSol, p.slot);
      }
      if (await pools.add(mint)) {
        const p = pools.get(mint);
        if (p) publish(mint, p.priceSol, p.slot);
        return;
      }
      /* Not Pump.fun and not PumpSwap: the screen keeps Jupiter's price. */
      notOurs.set(mint, Date.now());
    } catch (e) {
      log(`follow ${mint} failed: ${(e as Error).message}`);
    } finally {
      following.delete(mint);
    }
  })();
  following.set(mint, job);
  return job;
}

/*
 * A SCREEN'S WHOLE LIST IN THREE READS. follow() one mint at a time cost up
 * to three reads each, so a 60-token screen was ~180 reads in one instant and
 * Helius refused most of them. Here every unknown curve is one read, every
 * unknown pool one more, their vaults one more; and a mint that failed
 * (rather than was not found) is tried again on the next pass.
 */
const pending = new Set<string>();
let batching: Promise<void> | null = null;
function followMany(mints: string[]): void {
  for (const m of mints) {
    if (curves.has(m) || pools.has(m)) continue;
    if ((notOurs.get(m) ?? 0) > Date.now() - 10 * 60_000) continue;
    pending.add(m);
  }
  /*
   * Started only when there is work, and cleared in .finally(). The first
   * version was `batching ??= (async () => {...; batching = null})()`: with
   * nothing pending the async body finished before `??=` stored its result, so
   * a finished promise was stored AFTER the clear, and no batch ever ran
   * again. The 10-second sweep calls this with a fully known list, so ten
   * seconds after every start the relay stopped following new tokens.
   * Measured 3 Dec 2026: four of eight pool tokens never priced.
   */
  if (batching || pending.size === 0) return;
  batching = (async () => {
    while (pending.size) {
      const batch = [...pending];
      pending.clear();
      try {
        const onCurve = await curves.trackMany(batch, (a) => readMany(key, a));
        const rest = batch.filter((m) => !onCurve.has(m));
        const inPool = rest.length ? await pools.addMany(rest) : new Set<string>();
        for (const m of batch) {
          if (onCurve.has(m)) {
            const p = curves.get(m);
            if (p) publish(m, p.priceSol, p.slot);
          } else if (inPool.has(m)) {
            const p = pools.get(m);
            if (p) publish(m, p.priceSol, p.slot);
          } else notOurs.set(m, Date.now());
        }
        log(`followed ${batch.length}: ${onCurve.size} on a curve, ${inPool.size} in a pool, the rest left to Jupiter`);
      } catch (e) {
        log(`batch of ${batch.length} failed, retrying: ${(e as Error).message}`);
        for (const m of batch) pending.add(m);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  })().finally(() => {
    batching = null;
  });
}

/* A seeded pool's first price arrives after the seed read, not at add();
   publish whatever the pools know every second so it reaches the screens. */
setInterval(() => {
  for (const p of pools.all()) {
    const prev = latest.get(p.mint);
    /* Same slot, new number: the last trade replacing the balance ratio. */
    if (!prev || p.slot > prev.slot || (p.slot === prev.slot && p.priceSol !== prev.sol)) publish(p.mint, p.priceSol, p.slot);
  }
}, 1000);

/* Every 10 seconds, watch what is on someone's screen plus the newest
   lists, and let go of everything else. */
setInterval(() => {
  const wanted = new Set<string>();
  for (const s of screens) for (const m of s.mints) wanted.add(m);
  curves.keep([...board.fresh(NEW_WATCHED).map((r) => r.mint), ...wanted]);
  /* Anything on a screen that is still not followed (a lost read) is tried again. */
  followMany([...wanted]);
  const keepPools = new Set([...recentGraduations, ...wanted]);
  for (const m of [...latest.keys()]) {
    if (pools.has(m) && !keepPools.has(m)) pools.remove(m);
    if (!curves.has(m) && !pools.has(m) && !wanted.has(m)) latest.delete(m);
  }
}, 10_000);

/* ---- http ---- */
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://relay");
  const cors = { "access-control-allow-origin": "*" };

  if (url.pathname === "/prices") {
    const mints = (url.searchParams.get("mints") ?? "").split(",").filter((m) => MINT.test(m)).slice(0, MAX_PER_SCREEN);
    res.writeHead(200, { ...cors, "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
    res.write("retry: 2000\n\n");
    const s: Screen = { res, mints: new Set(mints), queue: new Map(), solUsdSent: sol.usd };
    screens.add(s);
    for (const m of mints) enqueue(s, m);
    followMany(mints);
    req.on("close", () => screens.delete(s));
    return;
  }

  if (url.pathname === "/board") {
    const usd = sol.usd ?? 0;
    const row = (mint: string) => {
      const p = latest.get(mint);
      return p ? { priceSol: p.sol, usd: p.sol * usd, marketCapUsd: p.sol * usd * 1e9, slot: p.slot } : null;
    };
    res.writeHead(200, { ...cors, "content-type": "application/json" });
    res.end(JSON.stringify({
      new: board.fresh(50).map((r) => ({ mint: r.mint, symbol: r.symbol, name: r.name, uri: r.uri, seenAt: r.seenAt, price: row(r.mint) })),
      graduated: board.graduated(50).map((g) => ({ mint: g.mint, symbol: g.row?.symbol ?? null, graduatedAt: g.graduatedAt, price: row(g.mint) })),
    }));
    return;
  }

  if (url.pathname === "/health") {
    res.writeHead(200, { ...cors, "content-type": "application/json" });
    res.end(JSON.stringify({
      screens: screens.size, priced: latest.size, curves: curves.all().length, pools: pools.size,
      watching: watcher.watching, solUsd: sol.usd, mb: +(watcher.bytes / 1e6).toFixed(2), uptimeS: Math.round(process.uptime()),
    }));
    return;
  }

  res.writeHead(404, cors);
  res.end();
}).listen(PORT, () => log(`relay on http://localhost:${PORT}`));
