"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { useLiveToken } from "@/lib/auth/use-live-token";
import Link from "next/link";
import { fetchFeed, fetchLeaders } from "@/lib/social/client";
import type { Leader } from "@/lib/social/leaders";
import { usd, money, pct } from "@/lib/format";
import type { PublicTrade } from "@/lib/social/profiles";
import { TradeRow } from "@/components/social/trade-row";
import { useTokenMeta } from "./use-token-meta";
import { useNow } from "./use-now";
import { poll } from "@/components/trade/poll";

/**
 * The social contents of the left panel: the feed, and the leaderboard.
 *
 * NEITHER INVENTS ANYTHING. They were rendering made-up people with
 * invented P&L — six squawk cards and five leaders with figures like
 * "+$16.7M". Placeholder social proof is the one kind of fixture that is
 * actively harmful to ship: it is indistinguishable from the real thing to
 * anyone looking at the screen, it sets the expectation that the numbers mean
 * something, and on a trading product a fabricated leaderboard is a claim
 * about other people's returns.
 *
 * The empty states say what will fill them, which is more useful than fake
 * rows and is honest about where the product actually is.
 *
 * Both live in one file because they are the same thing rendered two ways:
 * people — one ordered by time, one ordered by what they did for others.
 */

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="p-4 text-center font-sans text-[11.5px] leading-relaxed text-ash">
      {children}
    </p>
  );
}

type Scope = "everyone" | "following";

/**
 * The feed: what people on cipher traded, in the words they used.
 *
 * TWO VIEWS, and the order matters.
 *
 *   Everyone    every public trade, newest first. The default, and open to a
 *               visitor who has not signed in. It is how you find someone
 *               worth following: until 13 Oct 2026 the only feed was
 *               Following, which is empty on day one, and the only way to
 *               find a trader was to already know their handle.
 *   Following   only the people you chose.
 *
 * Neither is ranked — by time, never by profit (see everyoneFeed). Empty
 * means empty and says which kind: nothing here is padded.
 *
 * Each row's sentence can be taken into your own bar with "Use this order",
 * and each fill links to its receipt on devnet once it has one — both live in
 * components/social/trade-row.tsx.
 */
export function FeedList() {
  const { authenticated } = usePrivy();
  const liveToken = useLiveToken();
  const router = useRouter();
  const now = useNow(30_000);
  const [scope, setScope] = useState<Scope>("everyone");
  /* Keyed by scope, so switching shows that view's own rows (or its own
     "Loading…"), never the other view's rows under the wrong heading. */
  const [loaded, setLoaded] = useState<Partial<Record<Scope, PublicTrade[]>>>({});
  const [go, setGo] = useState("");
  /* Which views last FAILED to load. Without it a server error and a slow
     network looked the same: "Loading…", for as long as the page was open —
     which is what this tab showed through the ten days the database was down. */
  const [failed, setFailed] = useState<Partial<Record<Scope, boolean>>>({});
  const trades = loaded[scope] ?? null;
  const meta = useTokenMeta(trades?.map((t) => t.mint) ?? []);
  const locked = scope === "following" && !authenticated;

  useEffect(() => {
    if (locked) return;
    let alive = true;
    const pull = () =>
      void liveToken()
        .then((token) => fetchFeed(token, scope))
        .then((t) => {
          if (!alive) return;
          if (t) setLoaded((was) => ({ ...was, [scope]: t }));
          setFailed((was) => ({ ...was, [scope]: !t }));
        });
    pull();
    const stopPoll = poll(pull, 20_000);
    return () => {
      alive = false;
      stopPoll();
    };
  }, [authenticated, liveToken, scope, locked]);

  return (
    <div className="flex flex-col">
      <div className="flex gap-1.5 border-b border-hairline p-2">
        {(
          [
            ["everyone", "Everyone"],
            ["following", "Following"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setScope(k)}
            aria-pressed={scope === k}
            className={`rounded-lg border px-2.5 py-1 font-sans text-[11.5px] font-semibold transition-colors ${
              scope === k ? "border-line bg-slate text-champagne" : "border-transparent text-ash hover:text-champagne"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const h = go.trim().replace(/^@/, "").toLowerCase();
          if (h) router.push(`/u/${h}`);
        }}
        className="flex gap-1.5 border-b border-hairline p-2"
      >
        <input
          id="feed-find"
          value={go}
          onChange={(e) => setGo(e.target.value)}
          placeholder="Find a trader — @handle"
          className="min-w-0 flex-1 rounded-lg border border-line bg-slate px-2.5 py-1.5 font-sans text-[12px] text-champagne outline-none placeholder:text-mute focus:border-action"
        />
        <button className="rounded-lg border border-line px-2.5 font-sans text-[11px] font-semibold text-ash hover:text-champagne">
          Go
        </button>
      </form>
      {locked ? (
        <Empty>Sign in to follow traders. Their trades land here, with the sentence behind each one.</Empty>
      ) : trades === null ? (
        <Empty>
          {failed[scope]
            ? "The feed can't be reached right now. It retries by itself every 20 seconds."
            : "Loading…"}
        </Empty>
      ) : trades.length === 0 ? (
        scope === "everyone" ? (
          <Empty>
            No public trades yet. When there are, every trade shows here with the sentence that
            placed it.
          </Empty>
        ) : (
          <Empty>
            Nothing yet. Open <b>Everyone</b>, pick a trader, and follow them from their profile.
          </Empty>
        )
      ) : (
        trades.map((t) => <TradeRow key={t.id} t={t} meta={meta[t.mint]} now={now} />)
      )}
    </div>
  );
}

/**
 * The leaderboard.
 *
 * IT RANKS ON WHAT A TRADER MADE OTHER PEOPLE, never on their own P&L. fomo
 * ranks on public P&L and win rate; Axiom's Trader Scan ranks a wallet's own
 * realised PnL. Both do it because that number is already lying around, and
 * both therefore rank the lucky alongside the good and cannot tell a leader
 * from someone distributing to their followers. You can fake your own P&L.
 * You cannot fake other people's without paying them real money.
 *
 * THIS SAID "fills once copy trading is live" FOR A MONTH, and that was wrong
 * by one step. Copy trading is one way to observe influence; "use this order"
 * is another, and it already ships. The number is the same shape either way —
 * profit booked by people who acted on your sentence — so phase 4 feeds this
 * rather than replacing it. What was actually missing was that say.ts threw
 * the author away at the handover (lib/social/leaders.ts).
 *
 * NEGATIVE RANKS ARE SHOWN. A leader whose takers lost money sits at the
 * bottom in red rather than being filtered out, because that is the entire
 * claim this board makes and hiding it would make it another vanity list.
 */
export function LeaderList() {
  const [rows, setRows] = useState<Leader[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    /*
     * A FAILED LOAD IS NOT AN EMPTY BOARD. This turned `null` (the request
     * failed) into `[]`, so a database outage rendered as "No leaders yet" —
     * a statement about other people's results that was simply not known.
     * It now says it could not load, and asks again until it can.
     */
    const pull = () =>
      void fetchLeaders().then((r) => {
        if (!live) return;
        if (r) setRows(r);
        setFailed(!r);
      });
    pull();
    const stopPoll = poll(pull, 30_000);
    return () => {
      live = false;
      stopPoll();
    };
  }, []);

  if (rows === null) {
    return (
      <Empty>
        {failed
          ? "The leaderboard can't be reached right now. It retries by itself every 30 seconds."
          : "Loading…"}
      </Empty>
    );
  }
  if (rows.length === 0) {
    return (
      <Empty>
        No leaders yet. This ranks on how much a trader made <b>other people</b>, not on their
        own P&amp;L — so it fills the first time someone takes a sentence from the feed and
        closes a trade on it.
      </Empty>
    );
  }

  /* The bar is scaled to the largest ABSOLUTE number on the board, so a big
     loss reads as big. Scaling to the top profit alone would draw every
     negative leader as a hairline and quietly undersell the warning. */
  const widest = Math.max(...rows.map((r) => Math.abs(r.profitUsd)), 1);

  return (
    <div className="flex flex-col">
      {/* The ranking rule stays on screen, not only in the empty state. It is
          the one thing about this list that is not obvious from looking at
          it, and it is the reason the list exists. */}
      <p className="border-b border-hairline px-3 py-2 font-sans text-[10.5px] leading-relaxed text-mute">
        Ranked by what each trader made <span className="text-ash">other people</span> — profit
        booked by anyone who took their order.
      </p>
      {rows.map((l) => (
        <LeaderRow key={l.handle} l={l} widest={widest} />
      ))}
    </div>
  );
}

function LeaderRow({ l, widest }: { l: Leader; widest: number }) {
  const up = l.profitUsd >= 0;
  const share = Math.min(100, (Math.abs(l.profitUsd) / widest) * 100);
  return (
    <Link
      href={`/u/${l.handle}`}
      className="group relative block border-b border-hairline px-3 py-2.5 transition-colors hover:bg-slate"
    >
      {/* The scale bar, behind the words. A ranking you can read at a glance
          without reading a single number — and it fades out to the right so
          it never competes with the text sitting on it. */}
      <span
        aria-hidden
        style={{ width: `${share}%` }}
        className={`pointer-events-none absolute inset-y-0 left-0 ${
          up ? "bg-up/[0.07]" : "bg-down/[0.07]"
        } [mask-image:linear-gradient(to_right,black,transparent)]`}
      />
      <div className="relative flex items-baseline gap-2">
        <span
          className={`w-4 shrink-0 font-mono text-[11px] tabular-nums ${
            l.rank <= 3 ? "font-bold text-accent" : "text-mute"
          }`}
        >
          {l.rank}
        </span>
        <span className="truncate font-sans text-[12.5px] font-semibold text-champagne group-hover:underline">
          {l.displayName ?? `@${l.handle}`}
        </span>
        <span
          className={`ml-auto shrink-0 font-mono text-[13px] font-bold tabular-nums ${
            up ? "text-up" : "text-down"
          }`}
        >
          {up ? "+" : "−"}
          {money(l.profitUsd)}
        </span>
      </div>
      <div className="relative mt-0.5 flex items-baseline gap-1.5 pl-6 font-sans text-[10.5px] text-ash">
        <span className="tabular-nums">{Math.round(l.winPct)}% won</span>
        <span className="text-mute">·</span>
        <span className={`tabular-nums ${up ? "text-up/80" : "text-down/80"}`}>
          {pct(l.returnPct, false)}
        </span>
        <span className="text-mute">·</span>
        {/* The sample size, because a 100% win rate over one trade is not a
            record and the number that says so has to be next to it. */}
        <span className="tabular-nums text-mute">
          {l.takers} {l.takers === 1 ? "trader" : "traders"}, {l.closes}{" "}
          {l.closes === 1 ? "close" : "closes"}
        </span>
      </div>
    </Link>
  );
}
