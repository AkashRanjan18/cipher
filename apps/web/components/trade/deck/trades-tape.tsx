"use client";

import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useState } from "react";
import type { Trade } from "@/lib/chain/trades";
import { money } from "@/lib/format";
import { hueOf } from "@/lib/social/identity";
import { poll } from "../poll";
import { useLiveTape } from "@/components/live-prices/use-live-tape";
import { mergeTape } from "@/lib/live/tape";
import { useNow } from "../use-now";
import type { CoinTrade } from "./use-coin-feed";

/**
 * The column beside the chart (21 Dec 2026, the user's design): Trades and
 * Following.
 *
 * TRADES is the coin's real onchain tape — lib/chain/trades.ts — each row a
 * link to its transaction on Solscan.
 *
 * FOLLOWING is cipher fills in this coin by people you follow, linking to
 * their profile. The design highlighted followed traders inside the onchain
 * tape; that needs a wallet-to-person map cipher does not have (and paper
 * fills are not onchain at all), so they are a tab of their own instead of
 * colour on rows we cannot attribute.
 */
export function TradesTape({
  mint,
  coin,
  following,
}: {
  /** Null when the chart is not a Solana token: there is no tape to show. */
  mint: string | null;
  coin: string;
  following: CoinTrade[] | null;
}) {
  const { authenticated: signedIn } = usePrivy();
  const [tab, setTab] = useState<"trades" | "following">("trades");
  const mine = (following ?? []).filter((t) => t.following);

  return (
    <section aria-label="Live trades" className="deck-card deck-tape flex min-h-0 flex-col overflow-hidden">
      <div role="tablist" className="deck-tabs flex shrink-0 px-1">
        {(["trades", "following"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="deck-tab">
            {k === "trades" ? "Trades" : "Following"}
          </button>
        ))}
      </div>

      <div className="deck-tape__head grid shrink-0">
        <span>Time</span>
        <span className="text-right">Amount</span>
        <span className="text-right">{tab === "trades" ? "Wallet" : "Trader"}</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "trades" ? (
          <TapeList mint={mint} coin={coin} />
        ) : !signedIn ? (
          <p className="deck-empty">Sign in and follow traders to see their trades in {coin} here.</p>
        ) : following === null ? (
          <p className="deck-empty">Couldn&apos;t load the people you follow. Trying again shortly.</p>
        ) : mine.length === 0 ? (
          <p className="deck-empty">Nobody you follow has traded {coin} on cipher yet.</p>
        ) : (
          mine.map((t) => (
            <Link key={t.id} href={`/u/${t.handle}`} className="deck-tape__row grid">
              <span className="text-(--d-faint)">{clock(t.ts * 1000)}</span>
              <span className={`text-right ${t.side === "buy" ? "text-(--d-up)" : "text-(--d-down)"}`}>
                {t.valueUsd === null ? (t.side === "buy" ? "bought" : "sold") : `${t.side === "buy" ? "+" : "−"}${money(t.valueUsd)}`}
              </span>
              <span className="truncate text-right font-sans font-medium" style={{ color: hueOf(t.handle) }}>
                @{t.handle}
              </span>
            </Link>
          ))
        )}
      </div>

      <p className="deck-tape__foot shrink-0">
        {tab === "trades"
          ? "Every row is a real swap. New ones show the moment they land; the wallet and transaction link follow seconds later."
          : "Paper and real trades by people you follow, on cipher."}
      </p>
    </section>
  );
}

/**
 * The coin's tape: GeckoTerminal's listed trades, with the relay's newest on
 * top until they are listed (lib/live/tape.ts). Used in the Trades tab under
 * the chart and in the column above.
 */
export function TapeList({ mint, coin }: { mint: string | null; coin: string }) {
  const [tape, setTape] = useState<Trade[] | null>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setTape([]);
    setLoading(true);
    if (!mint) return;
    let alive = true;
    const pull = () =>
      void fetch(`/api/trades?mint=${mint}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { trades?: Trade[] } | null) => {
          if (!alive) return;
          setTape(b?.trades ?? null);
          setLoading(false);
        })
        .catch(() => {
          if (alive) {
            setTape(null);
            setLoading(false);
          }
        });
    pull();
    const stop = poll(pull, 10_000);
    return () => {
      alive = false;
      stop();
    };
  }, [mint]);

  /* The relay's trades on top until GeckoTerminal lists them (lib/live/tape.ts). */
  const live = useLiveTape(mint);
  const now = useNow(5_000);
  const rows = tape === null ? null : mergeTape(tape, live, now ?? Date.now());

  /* The largest trade listed, for the size bars. */
  const biggest = Math.max(1, ...(rows ?? []).map((t) => t.usd));

  return (
    <>
      {
          !mint ? (
            <p className="deck-empty">{coin} here is a chart, not a Solana token, so it has no onchain tape.</p>
          ) : rows === null ? (
            <p className="deck-empty">Couldn&apos;t load trades. Trying again shortly.</p>
          ) : rows.length === 0 ? (
            <p className="deck-empty">{loading ? "Loading trades…" : `No recent trades in ${coin}.`}</p>
          ) : (
            rows.map((t) => {
              const bar = {
                /* Size at a glance, as the best tapes do: a bar behind the row
                   as long as this trade is against the largest one listed. */
                background: `linear-gradient(to left, ${
                  t.side === "buy" ? "rgba(43,196,106,0.08)" : "rgba(242,85,59,0.08)"
                } ${Math.max(2, Math.round((t.usd / biggest) * 100))}%, transparent 0)`,
              };
              const cells = (wallet: string) => (
                <>
                  <span className="text-(--d-faint)">{clock(t.ts)}</span>
                  <span className={`text-right ${t.side === "buy" ? "text-(--d-up)" : "text-(--d-down)"}`}>
                    {t.side === "buy" ? "+" : "−"}
                    {tapeUsd(t.usd)}
                  </span>
                  <span className="text-right font-sans text-(--d-muted)">{wallet}</span>
                </>
              );
              if ("tx" in t)
                return (
                  <a
                    key={t.tx + t.wallet}
                    href={`https://solscan.io/tx/${t.tx}`}
                    target="_blank"
                    rel="noreferrer"
                    className="deck-tape__row grid"
                    title="Open this transaction on Solscan"
                    style={bar}
                  >
                    {cells(`${t.wallet.slice(0, 3)}…${t.wallet.slice(-2)}`)}
                  </a>
                );
              return (
                <div
                  key={t.live}
                  className="deck-tape__row grid"
                  title="Just landed: seen in the coin's pool. Its wallet and transaction appear when the trade is listed."
                  style={bar}
                >
                  {cells("…")}
                </div>
              );
            })
          )
      }
    </>
  );
}

/** Whole dollars from $10, cents below it — a tape is read at a glance. */
function tapeUsd(n: number): string {
  return n >= 10 ? `$${Math.round(n).toLocaleString("en-US")}` : money(n);
}

/** Local wall-clock, to the second, like an exchange tape. */
function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { hour12: false });
}
