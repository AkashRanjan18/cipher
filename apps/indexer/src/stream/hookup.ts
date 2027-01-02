import { connectStream, type StreamStats } from "./grpc.ts";
import { Market, type CoinStats } from "./market.ts";
import { launchOf, swapsOf } from "./swaps.ts";
import { QUOTES } from "./programs.ts";

/**
 * Stream -> Market -> the relay's screens (3 Jan 2027).
 *
 * Switched on only when GRPC_URL is set, so the relay runs exactly as before
 * until the stream is bought. When it is on, every priced trade of every coin
 * reaches publish(): a coin on someone's screen moves on any pool's trade,
 * not only the one pool the relay happened to subscribe to.
 *
 * cipher: the Helius per-coin subscriptions keep running beside it as the
 * fallback. Once the stream has run clean for a few days they can be limited
 * to "stream down", which also ends the mid-month Helius allowance problem.
 */

export interface Publish {
  (mint: string, priceSol: number, slot: number, liqSol: number | null, trade?: { side: "buy" | "sell"; sol: number }, priceUsd?: number): void;
}

export interface StreamHookup {
  market: Market;
  stats: StreamStats;
  launchesSeen: () => number;
  close: () => void;
}

export function startStream(url: string, token: string, publish: Publish, solUsd: () => number | null, log: (l: string) => void): StreamHookup {
  const market = new Market();
  let launches = 0;
  const { stats, close } = connectStream(url, token, (tx) => {
    const now = Date.now();
    const usd = solUsd();
    /* The launch first, so the creator's own first buy in the same transaction counts as theirs. */
    const l = launchOf(tx);
    if (l) market.addLaunch(l, now), launches++;
    for (const s of swapsOf(tx)) {
      const st = market.addSwap(s, usd, now);
      /* Every trade is sent, dust included, so trade counts are whole; it
         carries the coin's current price and slot, which dust never moves. */
      if (!st || !st.priceUsd || !usd) continue;
      const inUsd = QUOTES[s.quoteMint].usd;
      const sol = inUsd ? s.quoteAmount / usd : s.quoteAmount;
      const liqSol = st.liquidityUsd ? st.liquidityUsd / 2 / usd : null;
      /* A dollar price only for a dollar pool: a SOL coin stays in SOL so the
         relay re-prices it as SOL moves, exactly as before. */
      if (inUsd) publish(s.mint, st.priceUsd / usd, st.slot, liqSol, { side: s.side, sol }, st.priceUsd);
      else publish(s.mint, st.priceSol, st.slot, liqSol, { side: s.side, sol });
    }
  }, log);
  const sweep = setInterval(() => market.evict(Date.now()), 10 * 60_000);
  sweep.unref();
  return { market, stats, launchesSeen: () => launches, close: () => (clearInterval(sweep), close()) };
}

export type { CoinStats };
