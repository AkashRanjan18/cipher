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
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { connectHelius, probeHelius, rpc, readMany, useBackup } from "./helius.ts";
import { connectLaunches } from "./pumpportal.ts";
import { connectSolUsd } from "./sol-usd.ts";
import { Board } from "./board.ts";
import { LivePrices } from "./live-prices.ts";
import { PoolPrices } from "./pool-prices.ts";
import { DexPools, type DexPrice } from "./dex-pools.ts";
import { health, shouldRestart, type Health } from "./health.ts";
import { Pulse, jupiter } from "./pulse.ts";
import { LaunchBoardCache } from "./launch-board.ts";
import { startStream } from "./stream/hookup.ts";

/** A variable that may be absent: the stream is off until it is bought. */
function optionalEnv(name: string): string {
  try {
    return env(name);
  } catch {
    return "";
  }
}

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
const MAX_PER_SCREEN = 100;    // Discover asks for 100 coins; every row it shows is streamed
const FLUSH_MS = 50;

const key = env("HELIUS_API_KEY");
/* Optional: Alchemy as the backup when Helius's allowance runs out (helius.ts). */
const alchemy = (() => {
  try {
    return env("ALCHEMY_API_KEY");
  } catch {
    return "";
  }
})();
if (alchemy) useBackup(`https://solana-mainnet.g.alchemy.com/v2/${alchemy}`, `wss://solana-mainnet.g.alchemy.com/v2/${alchemy}`);
const log = (l: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${l}`);
const sol = connectSolUsd((l) => log(`[sol-usd] ${l}`));
const board = new Board();
const startedAt = Date.now();

/* The board from before the last restart, so a deploy or a self-heal does not
   empty the New column (see Board.load). A missing or broken file is a
   fresh start, nothing worse. */
const BOARD_FILE = new URL("../board.json", import.meta.url);
try {
  log(`board: ${board.load(JSON.parse(readFileSync(BOARD_FILE, "utf8")), Date.now())} launches restored`);
} catch {
  log("board: starting empty");
}
function saveBoard(): void {
  try {
    /* Written aside and renamed: a crash mid-write cannot leave half a file. */
    const tmp = new URL("../board.json.tmp", import.meta.url);
    writeFileSync(tmp, JSON.stringify(board.dump()));
    renameSync(tmp, BOARD_FILE);
  } catch (e) {
    log(`board: save failed: ${(e as Error).message}`);
  }
}
setInterval(saveBoard, 5_000).unref();

/* ---- Beads' board (pulse.ts): Jupiter's three columns plus a seven-day
   Final Stretch memory. Its own loops and its own file, so nothing here can
   stall a price. ---- */
const pulse = new Pulse(jupiter);
const PULSE_FILE = new URL("../pulse.json", import.meta.url);
try {
  log(`pulse: ${pulse.load(JSON.parse(readFileSync(PULSE_FILE, "utf8")), Date.now())} final-stretch coins restored`);
} catch {
  log("pulse: starting empty");
}
let pulseBusy = false;
setInterval(() => {
  if (pulseBusy) return;
  pulseBusy = true;
  pulse
    .refresh(Date.now())
    .catch((e) => {
      if (pulse.failures % 30 === 1) log(`pulse: board failed: ${(e as Error).message}`);
    })
    .finally(() => (pulseBusy = false));
}, 4_000).unref();
let recheckBusy = false;
setInterval(() => {
  if (recheckBusy) return;
  recheckBusy = true;
  pulse
    .recheck(Date.now(), sol.usd)
    .catch((e) => log(`pulse: recheck failed: ${(e as Error).message}`))
    .finally(() => (recheckBusy = false));
}, 20_000).unref();
setInterval(() => {
  try {
    const tmp = new URL("../pulse.json.tmp", import.meta.url);
    writeFileSync(tmp, JSON.stringify(pulse.dump()));
    renameSync(tmp, PULSE_FILE);
  } catch (e) {
    log(`pulse: save failed: ${(e as Error).message}`);
  }
}, 30_000).unref();

/* ---- the Launches page's board (launch-board.ts): every new coin
   Jupiter knows, in ten slices. Its own loop; a failure here touches
   nothing else. ---- */
const launchBoard = new LaunchBoardCache();
let launchBusy = false;
const refreshLaunches = () => {
  if (launchBusy) return;
  launchBusy = true;
  launchBoard
    .refresh()
    .catch((e) => {
      if (launchBoard.failures % 30 === 1) log(`launches: board failed: ${(e as Error).message}`);
    })
    .finally(() => (launchBusy = false));
};
refreshLaunches();
setInterval(refreshLaunches, 5_000).unref();

/* ---- what is known: the latest price of every watched mint, in SOL ---- */
/* usd is set only for a coin priced against USDC/USDT (src/dex-pools.ts):
   that price is a dollar figure, and converting it to SOL and back would
   drift with SOL. Everything else is priced in SOL and converted on send. */
const latest = new Map<string, { sol: number; slot: number; liqSol: number | null; usd?: number }>();

/* A trade the relay just saw, for the screens' volume and trade counts. */
type Seen = { side: "buy" | "sell"; sol: number };

/* Before the first dial, so a spent allowance goes public from the start. */
await probeHelius(key, (l) => log(`[helius] ${l}`));
setInterval(() => void probeHelius(key, (l) => log(`[helius] ${l}`)), 10 * 60_000).unref();
const watcher = connectHelius(key, (u) => {
  const c = curves.onCurve(u.account, u.data, u.slot);
  if (c) return publish(c.mint, c.priceSol, c.slot, c.realSol, c.trade);
  const p = pools.onAccount(u.account, u.data, u.slot);
  if (p) return publish(p.mint, p.priceSol, p.slot, p.liqSol ?? null, p.last ? { side: p.last.side, sol: p.last.sol } : undefined);
  const x = dex.onAccount(u.account, u.data, u.slot);
  if (x) publishDex(x);
}, (l) => log(`[helius] ${l}`));
const curves = new LivePrices(watcher);
const pools = new PoolPrices(watcher, key);
/* Orca, Raydium and Meteora coins (2 Jan 2027). */
const dex = new DexPools(watcher, key);
const followed = (m: string) => curves.has(m) || pools.has(m) || dex.has(m);

/* The whole-chain stream (3 Jan 2027): on only once GRPC_URL is set. */
const grpcUrl = optionalEnv("GRPC_URL");
const stream = grpcUrl ? startStream(grpcUrl, optionalEnv("GRPC_TOKEN"), publish, () => sol.usd, (l) => log(`[stream] ${l}`)) : null;

const recentGraduations: string[] = [];
const launches = connectLaunches((e) => {
  /* PumpPortal can repeat itself across a reconnect: a screen hears each launch once. */
  const repeat = e.kind === "launch" && board.has(e.mint);
  board.apply(e, Date.now());
  if (!repeat) announce(e);
  curves.apply(e);
  if (e.kind === "launch") {
    const p = curves.get(e.mint);
    if (p) publish(e.mint, p.priceSol, p.slot, null);
    return;
  }
  recentGraduations.unshift(e.mint);
  recentGraduations.length = Math.min(recentGraduations.length, GRADUATED_WATCHED);
  /* The pool is made in the graduation's own transaction; give it a moment. */
  setTimeout(() => void follow(e.mint), 2000);
}, (l) => log(`[feed] ${l}`));

/* ---- launch streams: every New column, told the moment a token launches ---- */
const MAX_STREAMS = 2_000; // a micro VM; past this a screen keeps Jupiter's list
const boardStreams = new Set<ServerResponse>();
function boardSnapshot() {
  const usd = sol.usd;
  const row = (mint: string) => {
    const p = latest.get(mint);
    return p && usd ? { priceSol: p.sol, usd: p.sol * usd, marketCapUsd: p.sol * usd * 1e9, slot: p.slot } : null;
  };
  return {
    new: board.fresh(50).map((r) => ({ mint: r.mint, symbol: r.symbol, name: r.name, uri: r.uri, seenAt: r.seenAt, price: row(r.mint) })),
    graduated: board.graduated(50).map((g) => ({ mint: g.mint, symbol: g.row?.symbol ?? null, graduatedAt: g.graduatedAt, price: row(g.mint) })),
  };
}
function announce(e: { kind: string; mint: string }): void {
  if (boardStreams.size === 0) return;
  const r = e.kind === "launch" ? board.fresh(5).find((x) => x.mint === e.mint) : null;
  const msg = r
    ? `event: launch\ndata: ${JSON.stringify({ mint: r.mint, symbol: r.symbol, name: r.name, uri: r.uri, seenAt: r.seenAt, price: null })}\n\n`
    : `event: graduated\ndata: ${JSON.stringify({ mint: e.mint })}\n\n`;
  for (const res of boardStreams) res.write(msg);
}

/* ---- health ---- */
function signals() {
  return {
    now: Date.now(),
    startedAt,
    launches: { healthy: launches.healthy, lastHeard: launches.lastHeard, lastLaunch: launches.lastLaunch, redials: launches.redials },
    helius: { healthy: watcher.healthy, lastHeard: watcher.lastHeard, redials: watcher.redials },
    solUsd: { usd: sol.usd, updatedAt: sol.updatedAt, streamHealthy: sol.streamHealthy },
  };
}
let current: Health = health(signals());
const downSince = new Map<string, number>();
let lastProblems = "";
setInterval(() => {
  current = health(signals());
  const p = current.problems.join("; ");
  if (p !== lastProblems) log(p ? `UNHEALTHY: ${p}` : "healthy");
  lastProblems = p;
  /* The last resort: every feed redials itself, so a feed still down after
     ten minutes is a failure nobody predicted. Exit and let systemd start a
     clean process; the board is saved first and comes back with it. */
  const why = shouldRestart(current, Date.now(), downSince);
  if (why) {
    log(`SELF-HEAL: ${why}; restarting`);
    saveBoard();
    process.exit(1);
  }
}, 2_000).unref();
const healthEvent = () =>
  `event: health\ndata: ${JSON.stringify({ ok: current.ok, launches: current.launches, prices: current.prices, solUsd: current.solUsd })}\n\n`;

/* A clean stop (a deploy) saves the board first. */
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    saveBoard();
    process.exit(0);
  });
}

/* ---- screens ---- */
/*
 * One coin's line in a batch. m/usd/sol/slot are what every screen has read
 * since December; the rest were added 2 Jan 2027 and old screens ignore them.
 *   l        SOL in its pool or curve now (pool liquidity is twice this)
 *   b, s     buys and sells seen in this batch
 *   bv, sv   SOL bought and sold in this batch
 * The trade fields are SUMMED across the batch, never replaced: three trades
 * inside one 50ms window are three trades, though only the newest price.
 * cipher: per-slot, as PoolTracker reads it, so trades sharing a slot count as one.
 */
interface Line {
  m: string;
  usd: number;
  sol: number;
  slot: number;
  l?: number;
  b?: number;
  s?: number;
  bv?: number;
  sv?: number;
}
interface Screen {
  res: ServerResponse;
  mints: Set<string>;
  queue: Map<string, Line>;
  solUsdSent: number | null;
}
const screens = new Set<Screen>();

function publish(mint: string, priceSol: number, slot: number, liqSol: number | null, trade?: Seen, priceUsd?: number): void {
  const prev = latest.get(mint);
  if (prev && slot < prev.slot) return;
  const next: { sol: number; slot: number; liqSol: number | null; usd?: number } = { sol: priceSol, slot, liqSol: liqSol ?? prev?.liqSol ?? null };
  if (priceUsd !== undefined) next.usd = priceUsd;
  latest.set(mint, next);
  for (const s of screens) if (s.mints.has(mint)) enqueue(s, mint, trade);
}

/* The swap's size travels in SOL, as every other trade the screens add up;
   a USDC/USDT pool's dollars are turned into SOL at today's rate. No
   liquidity figure yet for these pools. */
function publishDex(p: DexPrice): void {
  const usd = sol.usd;
  let trade: Seen | undefined;
  if (p.trade) {
    const solAmount = p.priceUsd !== null ? (usd ? p.trade.quoteAmount / usd : 0) : p.trade.quoteAmount;
    if (solAmount > 0) trade = { side: p.trade.side, sol: solAmount };
  }
  if (p.priceUsd !== null) return publish(p.mint, usd ? p.priceUsd / usd : 0, p.slot, null, trade, p.priceUsd);
  if (p.priceSol !== null) publish(p.mint, p.priceSol, p.slot, null, trade);
}

function enqueue(s: Screen, mint: string, trade?: Seen): void {
  const p = latest.get(mint);
  const usd = sol.usd;
  if (!p || !usd) return;
  const was = s.queue.get(mint);
  const line: Line = p.usd !== undefined ? { m: mint, usd: p.usd, sol: p.usd / usd, slot: p.slot } : { m: mint, usd: p.sol * usd, sol: p.sol, slot: p.slot };
  if (p.liqSol !== null) line.l = p.liqSol;
  const b = (was?.b ?? 0) + (trade?.side === "buy" ? 1 : 0);
  const sl = (was?.s ?? 0) + (trade?.side === "sell" ? 1 : 0);
  const bv = (was?.bv ?? 0) + (trade?.side === "buy" ? trade.sol : 0);
  const sv = (was?.sv ?? 0) + (trade?.side === "sell" ? trade.sol : 0);
  if (b) (line.b = b), (line.bv = bv);
  if (sl) (line.s = sl), (line.sv = sv);
  s.queue.set(mint, line);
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
    s.res.write(healthEvent());
  }
  for (const res of boardStreams) res.write(healthEvent());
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
  if (followed(mint)) return Promise.resolve();
  if ((notOurs.get(mint) ?? 0) > Date.now() - 10 * 60_000) return Promise.resolve();
  const busy = following.get(mint);
  if (busy) return busy;
  const job = (async () => {
    try {
      if (await curves.track(mint, readAccount)) {
        const p = curves.get(mint)!;
        return publish(mint, p.priceSol, p.slot, p.realSol);
      }
      if (await pools.add(mint)) {
        const p = pools.get(mint);
        if (p) publish(mint, p.priceSol, p.slot, pools.liqSol(mint));
        return;
      }
      if ((await dex.addMany([mint])).has(mint)) {
        const p = dex.get(mint);
        if (p) publishDex(p);
        return;
      }
      /* No pool we can read: the screen keeps Jupiter's price. */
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
    if (followed(m)) continue;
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
        const rest2 = rest.filter((m) => !inPool.has(m));
        /* A Jupiter outage here must not fail the Pump.fun coins with it. */
        const inDex = rest2.length ? await dex.addMany(rest2).catch((e) => (log(`dex pools: ${(e as Error).message}`), new Set<string>())) : new Set<string>();
        for (const m of batch) {
          if (onCurve.has(m)) {
            const p = curves.get(m);
            if (p) publish(m, p.priceSol, p.slot, p.realSol);
          } else if (inPool.has(m)) {
            const p = pools.get(m);
            if (p) publish(m, p.priceSol, p.slot, pools.liqSol(m));
          } else if (inDex.has(m)) {
            const p = dex.get(m);
            if (p) publishDex(p);
          } else notOurs.set(m, Date.now());
        }
        log(`followed ${batch.length}: ${onCurve.size} on a curve, ${inPool.size} in a pool, ${inDex.size} on Orca/Raydium/Meteora, the rest left to Jupiter`);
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
    if (!prev || p.slot > prev.slot || (p.slot === prev.slot && p.priceSol !== prev.sol)) publish(p.mint, p.priceSol, p.slot, pools.liqSol(p.mint));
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
    if (!followed(m) && !wanted.has(m)) latest.delete(m);
  }
  /* Nobody is looking at it: stop paying for its stream. */
  for (const m of dex.mints()) if (!wanted.has(m)) dex.remove(m);
}, 10_000);

/* ---- http ---- */
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://relay");
  const cors = { "access-control-allow-origin": "*" };

  if (url.pathname === "/prices") {
    if (screens.size >= MAX_STREAMS) {
      res.writeHead(503, { ...cors, "retry-after": "10" });
      res.end();
      return;
    }
    const mints = (url.searchParams.get("mints") ?? "").split(",").filter((m) => MINT.test(m)).slice(0, MAX_PER_SCREEN);
    res.writeHead(200, { ...cors, "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
    res.write("retry: 2000\n\n");
    res.write(healthEvent());
    res.on("error", () => screens.delete(s));
    const s: Screen = { res, mints: new Set(mints), queue: new Map(), solUsdSent: sol.usd };
    screens.add(s);
    for (const m of mints) enqueue(s, m);
    followMany(mints);
    req.on("close", () => screens.delete(s));
    return;
  }

  /* Beads' three columns. Plain JSON: a screen asks every few seconds, and
     the answer is the same for everyone, so it is one in-memory read. */
  if (url.pathname === "/pulse") {
    res.writeHead(200, { ...cors, "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ...pulse.snapshot(Date.now()), remembered: pulse.remembered }));
    return;
  }

  /* The Launches page's board: built once, gzipped once, the same bytes for
     every screen. 503 when stale, so the page falls back to the website. */
  if (url.pathname === "/launches") {
    if (!launchBoard.fresh(Date.now())) {
      res.writeHead(503, { ...cors, "retry-after": "5" });
      res.end();
      return;
    }
    const gzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    res.writeHead(200, {
      ...cors,
      "content-type": "application/json",
      "cache-control": "no-store",
      vary: "accept-encoding",
      ...(gzip ? { "content-encoding": "gzip" } : {}),
    });
    res.end(gzip ? launchBoard.gz : launchBoard.json);
    return;
  }

  if (url.pathname === "/board") {
    res.writeHead(200, { ...cors, "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(boardSnapshot()));
    return;
  }

  /*
   * The New column, pushed. The whole list once on connect, then each launch
   * the moment PumpPortal reports it, and a health event every 2s so the
   * screen knows the list is live. Pushed rather than polled: a poll every
   * 1.5s from a thousand screens is 700 requests a second at a micro VM.
   */
  if (url.pathname === "/board/stream") {
    if (boardStreams.size >= MAX_STREAMS) {
      res.writeHead(503, { ...cors, "retry-after": "10" });
      res.end();
      return;
    }
    res.writeHead(200, { ...cors, "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
    res.write("retry: 2000\n\n");
    res.write(healthEvent());
    res.write(`event: board\ndata: ${JSON.stringify(boardSnapshot())}\n\n`);
    boardStreams.add(res);
    const drop = () => boardStreams.delete(res);
    req.on("close", drop);
    res.on("error", drop);
    return;
  }

  /* Every coin's live numbers from the stream, for up to 100 mints at once. 503 while it is off. */
  if (url.pathname === "/stats") {
    if (!stream) {
      res.writeHead(503, cors);
      res.end();
      return;
    }
    const mints = (url.searchParams.get("mints") ?? "").split(",").filter((m) => MINT.test(m)).slice(0, MAX_PER_SCREEN);
    res.writeHead(200, { ...cors, "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(mints.map((m) => stream.market.stats(m, sol.usd)).filter(Boolean)));
    return;
  }

  /* The newest launches from every launchpad the stream watches, newest first. */
  if (url.pathname === "/new") {
    if (!stream) {
      res.writeHead(503, cors);
      res.end();
      return;
    }
    res.writeHead(200, { ...cors, "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(stream.market.newest(Math.min(200, Number(url.searchParams.get("limit")) || 50))));
    return;
  }

  if (url.pathname === "/health") {
    /* 503 when anything is wrong: an outside monitor needs nothing but the code. */
    res.writeHead(current.ok ? 200 : 503, { ...cors, "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({
      ...current,
      screens: screens.size, boardStreams: boardStreams.size, priced: latest.size, curves: curves.all().length, pools: pools.size, dex: dex.size,
      watching: watcher.watching, solUsd: sol.usd, board: board.size, mb: +(watcher.bytes / 1e6).toFixed(2), uptimeS: Math.round(process.uptime()),
      stream: stream ? { ...stream.stats, coins: stream.market.size, swaps: stream.market.swapsSeen, launches: stream.launchesSeen() } : null,
    }));
    return;
  }

  res.writeHead(404, cors);
  res.end();
}).listen(PORT, () => log(`relay on http://localhost:${PORT}`));
