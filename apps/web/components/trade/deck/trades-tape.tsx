"use client";

import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useState } from "react";
import type { Trade } from "@/lib/chain/trades";
import { money } from "@/lib/format";
import { hueOf } from "@/lib/social/identity";
import { poll } from "../poll";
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

  const mine = (following ?? []).filter((t) => t.following);
  /* The largest trade listed, for the size bars. */
  const biggest = Math.max(1, ...(tape ?? []).map((t) => t.usd));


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
          !mint ? (
            <p className="deck-empty">{coin} here is a chart, not a Solana token, so it has no onchain tape.</p>
          ) : tape === null ? (
            <p className="deck-empty">Couldn&apos;t load trades. Trying again shortly.</p>
          ) : tape.length === 0 ? (
            <p className="deck-empty">{loading ? "Loading trades…" : `No recent trades in ${coin}.`}</p>
          ) : (
            tape.map((t) => (
              <a
                key={t.tx + t.wallet}
                href={`https://solscan.io/tx/${t.tx}`}
                target="_blank"
                rel="noreferrer"
                className="deck-tape__row grid"
                title="Open this transaction on Solscan"
                /* Size at a glance, as Axiom does: a bar behind the row as long
                   as this trade is against the largest one listed. */
                style={{
                  background: `linear-gradient(to left, ${
                    t.side === "buy" ? "rgba(43,196,106,0.08)" : "rgba(242,85,59,0.08)"
                  } ${Math.max(2, Math.round((t.usd / biggest) * 100))}%, transparent 0)`,
                }}
              >
                <span className="text-(--d-faint)">{clock(t.ts)}</span>
                <span className={`text-right ${t.side === "buy" ? "text-(--d-up)" : "text-(--d-down)"}`}>
                  {t.side === "buy" ? "+" : "−"}
                  {tapeUsd(t.usd)}
                </span>
                <span className="text-right font-sans text-(--d-muted)">
                  {t.wallet.slice(0, 3)}…{t.wallet.slice(-2)}
                </span>
              </a>
            ))
          )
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
          ? "Every row is a real swap and links to its transaction."
          : "Paper and real trades by people you follow, on cipher."}
      </p>
    </section>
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
