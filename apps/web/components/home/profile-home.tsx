"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import { AppHeader } from "@/components/nav/app-header";
import { useLoginModal } from "@/components/auth/login-modal";
import { Avatar } from "@/components/trade/avatar";
import { CoinMark } from "@/components/trade/coin-mark";
import { DemoBadge, NUM, signed, tone } from "@/components/people/bits";
import { DepositDialog } from "@/components/live/deposit-dialog";
import { WithdrawDialog } from "@/components/account/withdraw-dialog";
import { RewardsDialog } from "@/components/account/rewards-dialog";
import { TradeRow } from "@/components/social/trade-row";
import { PostBox, PostList, usePosts } from "@/components/social/posts";
import { poll } from "@/components/trade/poll";
import { forgetAll, recall, remember } from "@/lib/cache/screen-cache";
import { useTokenMeta } from "@/components/trade/use-token-meta";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchBalance, fetchHistory, solscanTx, type HistoryItem, type WalletBalance } from "@/lib/wallet/client";
import { fetchFeed, fetchMe, fetchProfile, type Me } from "@/lib/social/client";
import type { PublicTrade } from "@/lib/social/profiles";
import { useTraders } from "@/lib/people/source";
import { displayCap, type TokenInfo } from "@/lib/chain/tokens";
import { cipherVerified, merge, trending } from "@/lib/discover/rank";
import { compactUsd, money, pct, since, usd } from "@/lib/format";
import { useLiveRows } from "@/components/live-prices/use-relay-marks";

/**
 * HOME, the profile layout (31 Dec 2026, drawn from the user's reference).
 *
 *   header    search in the centre · cash and portfolio value · account
 *   left      a narrow panel: Tokens (Trending · Volume · Verified),
 *             Leaderboard (Profit · Win rate · Made backers), Feed
 *   main      cover, avatar, name, handle, hold time / trades / joined,
 *             following and followers, profile actions
 *             portfolio value with its ranges · cash with Withdraw/Deposit ·
 *             positions          |  your feed and your transactions
 * *
 * The page before it (home-view.tsx) is kept, not deleted: Sana, the movers,
 * What's new and Invite live there and can come back here on the user's word.
 * Left out of the reference on purpose: Perps (Cipher has none), and the
 * split-panel buttons (Cipher has no split layout). A control that does
 * nothing is worse than none.
 */

/* Three lists only (31 Dec 2026, the user): Trending, Volume, Verified.
   Verified is the Cipher verified rule in lib/discover/rank.ts. */
type Lane = "trending" | "volume" | "verified";
const LANES: [Lane, string][] = [
  ["trending", "Trending"],
  ["volume", "Volume"],
  ["verified", "Verified"],
];

/* The leaderboard's three orders. "Made backers" is what a leader made the
   people copying them; the user ruled out "copiers" as a word. */
type Rank = "profit" | "winrate" | "made";
const RANKS: [Rank, string][] = [
  ["profit", "Profit"],
  ["winrate", "Win rate"],
  ["made", "Made backers"],
];

interface Row {
  mint: string;
  symbol: string;
  icon: string | null;
  price: number | null;
  cap: number | null;
  /** Right-hand second line: a 24h move, or the bonding progress. */
  sub: { text: string; cls: string } | null;
}

/* ───────────────────────────── data ───────────────────────────── */

/* How long each remembered figure may open the page (lib/cache/screen-cache.ts).
   Display only: every one of them is re-read as soon as the page is up. */
const POOL_MS = 2 * 60_000;
const MINE_MS = 30 * 60_000;

function usePool() {
  const [tokens, setTokens] = useState<TokenInfo[] | null>(() => recall("home:pool", POOL_MS));
  const set = (t: TokenInfo[]) => {
    remember("home:pool", t);
    setTokens(t);
  };
  useEffect(() => {
    let alive = true;
    const get = (feed: string) =>
      fetch(`/api/discover?feed=${feed}&limit=100`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { tokens?: TokenInfo[] } | null) => b?.tokens ?? null)
        .catch(() => null);
    const load = async () => {
      const [a, b] = await Promise.all([get("traded"), get("organic")]);
      if (alive && (a || b)) set(merge(a ?? [], b ?? []));
    };
    void load();
    const stop = poll(load, 20_000);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return tokens;
}

function useWallet(enabled: boolean, uid: string | null) {
  const liveToken = useLiveToken();
  const [b, setB] = useState<WalletBalance | null | "failed">(() => (uid ? recall(`home:wallet:${uid}`, MINE_MS) : null));
  /* A different person signing in, in the same tab, never sees the last one's. */
  const [forUid, setForUid] = useState(uid);
  if (uid !== forUid) {
    setForUid(uid);
    setB(uid ? recall(`home:wallet:${uid}`, MINE_MS) : null);
  }
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const read = () =>
      void liveToken()
        .then(fetchBalance)
        .then((r) => {
          if (!alive) return;
          if (r && uid) remember(`home:wallet:${uid}`, r);
          setB((was) => r ?? (was && was !== "failed" ? was : "failed"));
        });
    read();
    const stop = poll(read, 30_000);
    return () => {
      alive = false;
      stop();
    };
  }, [enabled, liveToken, uid]);
  return b;
}

const moveOf = (n: number | null) => (n == null ? null : { text: pct(n), cls: n >= 0 ? "text-up" : "text-down" });

/* ───────────────────────────── page ───────────────────────────── */

export function ProfileHome() {
  const { ready, authenticated: signedIn, user } = usePrivy();
  const { open: openLogin } = useLoginModal();
  /* Bumped by the Post button: opens the Posts tab with the box focused. */
  const [write, setWrite] = useState(0);
  const liveToken = useLiveToken();

  /* Privy takes about a second and a half to say who is signed in (measured
     2 Jan 2027), and the profile, balance and posts each waited on it and
     then on each other. The last signed-in person in this tab is remembered,
     so their page opens at once with what it showed last time; Privy's answer
     then confirms it, or clears it all if they have signed out. */
  const [lastUid] = useState<string | null>(() => recall("home:uid", MINE_MS));
  const uid = ready ? (signedIn ? (user?.id ?? null) : null) : lastUid;
  const authenticated = ready ? signedIn : !!lastUid;
  useEffect(() => {
    if (!ready) return;
    if (signedIn && user?.id) remember("home:uid", user.id);
    else if (!signedIn && lastUid) forgetAll();
  }, [ready, signedIn, user?.id, lastUid]);

  const wallet = useWallet(ready && signedIn, uid);
  const [me, setMe] = useState<Me | null>(() => (uid ? recall(`home:me:${uid}`, MINE_MS) : null));
  const [dialog, setDialog] = useState<"deposit" | "withdraw" | "rewards" | null>(null);

  useEffect(() => {
    if (!ready || !signedIn) return;
    void liveToken()
      .then(fetchMe)
      .then((m) => {
        if (m && user?.id) remember(`home:me:${user.id}`, m);
        setMe((was) => m ?? was);
      });
  }, [ready, signedIn, liveToken, user?.id]);
  useEffect(() => {
    if (ready && !signedIn) setMe(null);
  }, [ready, signedIn]);

  const address =
    (user?.linkedAccounts.find((a) => a.type === "wallet" && a.chainType === "solana" && a.walletClientType === "privy") as
      | { address: string }
      | undefined)?.address ?? null;
  const held = wallet && wallet !== "failed" ? wallet : null;


  return (
    <div className="flex h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-[1920px] min-h-0 flex-1 flex-col gap-3 p-2 sm:px-4 sm:pt-3">
        <AppHeader />
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <CoinPanel />
          <main className="min-h-0 overflow-y-auto rounded-2xl">
            <ProfileTop ready={ready || !!lastUid} authenticated={authenticated} me={me} name={user?.google?.name ?? null} onLogin={openLogin} onRewards={() => setDialog("rewards")} onPost={() => setWrite((n) => n + 1)} />
            <div className="mt-4 grid gap-4 border-t border-line pt-4 xl:grid-cols-2">
              <div className="flex flex-col gap-3">
                <PortfolioValue held={held} authenticated={authenticated} />
                <Cash held={held} authenticated={authenticated} address={address} onDeposit={() => setDialog("deposit")} onWithdraw={() => setDialog("withdraw")} onLogin={openLogin} />
                <Positions held={held} authenticated={authenticated} />
              </div>
              <Activity authenticated={authenticated} uid={uid} handle={me?.profile.handle ?? null} write={write} />
            </div>
          </main>
        </div>
      </div>
      {dialog === "deposit" && address && <DepositDialog address={address} onClose={() => setDialog(null)} />}
      {dialog === "withdraw" && address && <WithdrawDialog address={address} onClose={() => setDialog(null)} />}
      {dialog === "rewards" && <RewardsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

/* ───────────────────────────── left: coins ───────────────────────────── */

/* Shared with the trading page (31 Dec 2026, the user): the same left panel
   there. `onPick` opens a coin in place; `onCollapse` adds a close button. */
/** One empty list, so an empty panel does not open a new relay line each render. */
const NONE: TokenInfo[] = [];

export function CoinPanel({ onPick, onCollapse, className = "" }: { onPick?: (mint: string) => void; onCollapse?: () => void; className?: string } = {}) {
  const [tab, setTab] = useState<"tokens" | "leaders" | "feed">("tokens");
  const [lane, setLane] = useState<Lane>("trending");
  const pool = usePool();

  /* Chosen and ordered on Jupiter's figures; then the live price laid over
     the chosen rows (use-relay-marks.ts), so rows move but do not reorder. */
  const chosen = useMemo<TokenInfo[] | null>(() => {
    if (!pool) return null;
    if (lane === "volume") return trending(pool).sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0)).slice(0, 60);
    if (lane === "verified") return cipherVerified(pool).slice(0, 60);
    return trending(pool).slice(0, 60);
  }, [lane, pool]);
  const live = useLiveRows(chosen ?? NONE);
  const rows = useMemo<Row[] | null>(() => {
    if (!chosen) return null;
    return live.map((t) => ({
      mint: t.mint,
      symbol: t.symbol,
      icon: t.icon,
      price: t.priceUsd,
      cap: displayCap(t),
      sub: moveOf(t.change24h),
    }));
  }, [chosen, live]);

  return (
    <aside className={`hidden min-h-0 flex-col rounded-2xl border border-line bg-panel lg:flex ${className}`}>
      <div className="flex items-center gap-1 border-b border-line px-3 py-2.5">
        {(
          [
            ["tokens", "Tokens"],
            ["leaders", "Leaderboard"],
            ["feed", "Feed"],
          ] as const
        ).map(([k, t]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-2.5 py-1 font-sans text-[15px] font-semibold ${tab === k ? "text-champagne" : "text-mute hover:text-ash"}`}>
            {t}
          </button>
        ))}
        {onCollapse && (
          <button onClick={onCollapse} aria-label="Close the coin list" title="Close" className="ml-auto grid size-7 place-items-center rounded-lg text-mute hover:text-champagne">
            «
          </button>
        )}
      </div>
      {tab === "tokens" && (
        <>
          <div className="flex gap-1.5 overflow-x-auto px-3 py-2.5 [scrollbar-width:none]">
            {LANES.map(([k, t]) => (
              <button
                key={k}
                onClick={() => setLane(k)}
                className={`shrink-0 rounded-lg border px-2.5 py-1 font-sans text-[13px] font-semibold ${lane === k ? "border-ash/40 bg-white/5 text-champagne" : "border-line text-ash hover:text-champagne"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
            {rows == null ? (
              <Empty>Loading coins…</Empty>
            ) : rows.length === 0 ? (
              <Empty>No coins here right now.</Empty>
            ) : (
              rows.map((r) => (
                <Link
                  key={r.mint}
                  href={`/trade?mint=${r.mint}`}
                  onClick={(e) => {
                    if (!onPick || e.metaKey || e.ctrlKey) return;
                    e.preventDefault();
                    onPick(r.mint);
                  }}
                  className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-white/[0.03]"
                >
                  <CoinMark symbol={r.symbol} icon={r.icon} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-sans text-[15px] font-semibold text-champagne">{r.symbol}</div>
                    <div className={`text-[13px] text-ash ${NUM} font-normal`}>{r.price != null ? usd(r.price) : "—"}</div>
                  </div>
                  <div className="text-right">
                    <div className={`text-[15px] text-champagne ${NUM}`}>
                      {r.cap != null ? compactUsd(r.cap) : "—"} <span className="font-sans text-[12px] font-normal text-ash">MC</span>
                    </div>
                    {r.sub && <div className={`text-[12.5px] ${r.sub.cls} ${NUM} font-medium`}>{r.sub.text}</div>}
                  </div>
                </Link>
              ))
            )}
          </div>
        </>
      )}
      {tab === "leaders" && <LeaderList />}
      {tab === "feed" && <EveryoneFeed />}
    </aside>
  );
}

function LeaderList() {
  const { traders, demo } = useTraders();
  const [rank, setRank] = useState<Rank>("made");
  const score = (t: (typeof traders & object)[number]): number =>
    rank === "profit" ? (t.earnedUsd ?? -Infinity) : rank === "winrate" ? (t.trades ? t.wins / t.trades : -Infinity) : (t.madeCopiersUsd ?? -Infinity);
  const value = (t: (typeof traders & object)[number]) =>
    rank === "winrate"
      ? { text: t.trades ? `${Math.round((t.wins / t.trades) * 100)}%` : "—", cls: "text-champagne" }
      : (() => {
          const n = rank === "profit" ? t.earnedUsd : t.madeCopiersUsd;
          return { text: n != null ? signed(n) : "—", cls: tone(n) };
        })();
  return (
    <>
    <div className="flex gap-1.5 overflow-x-auto px-3 py-2.5 [scrollbar-width:none]">
      {RANKS.map(([k, t]) => (
        <button
          key={k}
          onClick={() => setRank(k)}
          className={`shrink-0 rounded-lg border px-2.5 py-1 font-sans text-[13px] font-semibold ${rank === k ? "border-ash/40 bg-white/5 text-champagne" : "border-line text-ash hover:text-champagne"}`}
        >
          {t}
        </button>
      ))}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
      {demo && (
        <div className="px-2.5 pb-2">
          <DemoBadge />
        </div>
      )}
      {traders == null ? (
        <Empty>Loading leaders…</Empty>
      ) : traders.length === 0 ? (
        <Empty>No leaders yet. Leaders are ranked on what they made the people copying them.</Empty>
      ) : (
        [...traders].sort((a, b) => score(b) - score(a)).slice(0, 30).map((t, i) => (
          <Link key={t.handle} href={`/u/${t.handle}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-white/[0.03]">
            <span className="w-5 font-sans text-[13px] text-mute">{i + 1}</span>
            <Avatar who={t.handle} size={36} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-sans text-[15px] font-semibold text-champagne">{t.name}</div>
              <div className="font-sans text-[12.5px] text-ash">{t.copiers ?? "—"} backers</div>
            </div>
            <div className={`text-[14px] ${NUM} ${value(t).cls}`}>{value(t).text}</div>
          </Link>
        ))
      )}
    </div>
    </>
  );
}

function EveryoneFeed() {
  const liveToken = useLiveToken();
  const [trades, set] = useState<PublicTrade[] | null | "failed">(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    void liveToken()
      .then((t) => fetchFeed(t, "everyone"))
      .then((r) => set(r ?? "failed"));
  }, [liveToken]);
  const meta = useTokenMeta(trades && trades !== "failed" ? trades.map((t) => t.mint) : []);
  /* Posts sit in the feed beside trades, by time: what people did and what
     they said about it, in one stream. Trades are unix seconds, posts ms. */
  const posts = usePosts({});
  const written = Array.isArray(posts) ? posts : [];
  const stream = [
    ...(trades && trades !== "failed" ? trades.slice(0, 40).map((t) => ({ at: t.ts, trade: t, post: null })) : []),
    ...written.map((p) => ({ at: Math.floor(p.at / 1000), trade: null, post: p })),
  ].sort((a, b) => b.at - a.at);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
      {trades == null && posts === null ? (
        <Empty>Loading the feed…</Empty>
      ) : trades === "failed" && written.length === 0 ? (
        <Empty>Couldn&apos;t load the feed.</Empty>
      ) : stream.length === 0 ? (
        <Empty>No trades or posts yet.</Empty>
      ) : (
        stream.map((x) =>
          x.trade ? (
            <TradeRow key={`t${x.trade.id}`} t={x.trade} meta={meta[x.trade.mint]} now={now} use="link" />
          ) : (
            <div key={`p${x.post!.id}`} className="px-1">
              <PostList posts={[x.post!]} />
            </div>
          ),
        )
      )}
    </div>
  );
}

/* ───────────────────────────── main: profile ───────────────────────────── */

function ProfileTop({
  ready,
  authenticated,
  me,
  name,
  onLogin,
  onRewards,
  onPost,
}: {
  ready: boolean;
  authenticated: boolean;
  me: Me | null;
  name: string | null;
  onLogin: () => void;
  onRewards: () => void;
  onPost: () => void;
}) {
  const handle = me?.profile.handle ?? null;
  /* What everyone else sees on your public profile: your display name, else
     your handle, so home and /u/you never show two different names. */
  void name;
  const display = me ? (me.profile.displayName ?? handle) : null;
  const s = me?.stats;
  return (
    <section>
      {/* The cover: plain for now, the slot a picture of their own goes in. */}
      <div className="h-[150px] rounded-2xl border border-line bg-panel" />
      <div className="relative z-10 -mt-12 flex flex-wrap items-end justify-between gap-4 px-2">
        <div className="flex items-start gap-4">
          <div className="rounded-full bg-ground p-1.5">
            <Avatar who={handle ?? "you"} size={92} />
          </div>
          {/* Starts below the cover's bottom edge (the row overlaps it by
              48px), so the name never sits on the rectangle (2 Jan 2027). */}
          <div className="pt-[60px]">
            <div className="font-sans text-[22px] font-semibold text-champagne">{!ready ? "…" : authenticated ? (display ?? "…") : "Your profile"}</div>
            <div className="font-sans text-[17px] text-ash">{authenticated ? (handle ? `@${handle}` : "…") : "Log in to see it"}</div>
          </div>
        </div>
        <div className="flex items-center gap-6 pb-1.5">
          <Count n={s?.following} label="Following" />
          <Count n={s?.followers} label="Followers" />
          {authenticated ? (
            <div className="flex items-center gap-2">
              <button onClick={onPost} className="rounded-xl bg-[#f8f9fc] px-4 py-2 font-sans text-[14px] font-semibold text-[#121317] hover:bg-white">
                Post
              </button>
              {handle && (
                <Link href={`/u/${handle}`} className="rounded-xl border border-line px-4 py-2 font-sans text-[14px] font-semibold text-champagne hover:border-ash">
                  View profile
                </Link>
              )}
              <Link href="/settings" className="rounded-xl border border-line px-4 py-2 font-sans text-[14px] font-semibold text-champagne hover:border-ash">
                Edit profile
              </Link>
              <Link href="/history" className="rounded-xl border border-line px-3 py-2 font-sans text-[14px] font-semibold text-ash hover:text-champagne" title="History">
                History
              </Link>
              <button onClick={onRewards} className="rounded-xl border border-line px-3 py-2 font-sans text-[14px] font-semibold text-ash hover:text-champagne">
                Rewards
              </button>
            </div>
          ) : (
            <button onClick={onLogin} className="rounded-full bg-[#f8f9fc] px-5 py-2 font-sans text-[14px] font-semibold text-[#121317] hover:bg-white">
              Log in
            </button>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-5 px-3 font-sans text-[13.5px] text-ash">
        <span>{s ? `${s.trades} trade${s.trades === 1 ? "" : "s"}` : "— trades"}</span>
        <span>{s && s.sells ? `${Math.round((s.wins / s.sells) * 100)}% win rate` : "No closed trades"}</span>
        <span data-private>{s?.realisedUsd != null ? `${signed(s.realisedUsd)} realised` : "— realised"}</span>
      </div>
    </section>
  );
}

function Count({ n, label }: { n: number | undefined; label: string }) {
  return (
    <div className="text-center leading-tight">
      <div className={`text-[18px] text-champagne ${NUM}`}>{n ?? "—"}</div>
      <div className="font-sans text-[13px] text-ash">{label}</div>
    </div>
  );
}

/* ───────────────────────────── main: money ───────────────────────────── */

function PortfolioValue({ held, authenticated }: { held: WalletBalance | null; authenticated: boolean }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className={`text-[36px] leading-none text-champagne ${NUM}`} data-private>
        {authenticated ? (held?.totalUsd != null ? money(held.totalUsd) : "…") : "$0.00"}
      </div>
      <div className="mt-1.5 font-sans text-[13px] text-ash">Portfolio value</div>
      {/* cipher: no value history is stored yet, so there is no chart and no
          24h / 7d / 30d switch; both arrive with daily snapshots. */}
      <div className="mt-6 h-[120px] rounded-xl border border-dashed border-line/70 grid place-items-center font-sans text-[12.5px] text-mute">
        Your value over time appears here once you have traded for a day.
      </div>
    </div>
  );
}

function Cash({
  held,
  authenticated,
  address,
  onDeposit,
  onWithdraw,
  onLogin,
}: {
  held: WalletBalance | null;
  authenticated: boolean;
  address: string | null;
  onDeposit: () => void;
  onWithdraw: () => void;
  onLogin: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-3">
      <div className="grid h-11 w-11 place-items-center rounded-full border border-line font-sans text-[18px] text-champagne">$</div>
      <div className="flex-1">
        <div className="font-sans text-[13px] text-ash">Cash balance</div>
        <div className={`text-[17px] text-champagne ${NUM}`} data-private>
          {authenticated ? (held ? `${money(held.solUsd)} · ${held.sol.toFixed(3)} SOL` : "…") : "$0"}
        </div>
      </div>
      {authenticated ? (
        <>
          <button onClick={onWithdraw} disabled={!address} className="rounded-xl border border-line px-4 py-2.5 font-sans text-[14px] font-semibold text-champagne hover:border-ash disabled:opacity-40">
            Withdraw
          </button>
          <button onClick={onDeposit} disabled={!address} className="rounded-xl bg-[#f8f9fc] px-4 py-2.5 font-sans text-[14px] font-semibold text-[#121317] hover:bg-white disabled:opacity-40">
            Deposit
          </button>
        </>
      ) : (
        <button onClick={onLogin} className="rounded-xl bg-[#f8f9fc] px-4 py-2.5 font-sans text-[14px] font-semibold text-[#121317] hover:bg-white">
          Log in
        </button>
      )}
    </div>
  );
}

function Positions({ held, authenticated }: { held: WalletBalance | null; authenticated: boolean }) {
  const coins = held?.tokens ?? [];
  const meta = useTokenMeta(coins.map((c) => c.mint));
  return (
    <div className="rounded-2xl border border-line bg-panel">
      <div className="border-b border-line px-4 py-3 font-sans text-[15px] font-semibold text-champagne">Positions</div>
      {!authenticated ? (
        <Empty>Log in to see your coins.</Empty>
      ) : !held ? (
        <Empty>Reading your wallet…</Empty>
      ) : coins.length === 0 ? (
        <Empty>No coins yet. Buy one from the list on the left.</Empty>
      ) : (
        coins.map((c) => {
          const m = meta[c.mint];
          const sym = m?.symbol ?? c.mint.slice(0, 4);
          return (
            <Link key={c.mint} href={`/trade?mint=${c.mint}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]">
              <CoinMark symbol={sym} icon={m?.icon ?? null} size={32} />
              <div className="flex-1 font-sans text-[14px] font-semibold text-champagne">{sym}</div>
              <div className={`text-[14px] text-champagne ${NUM}`} data-private>
                {c.usd != null ? money(c.usd) : "—"}
              </div>
            </Link>
          );
        })
      )}
    </div>
  );
}

/* ───────────────────────────── main: activity ───────────────────────────── */

function Activity({ authenticated, uid, handle, write }: { authenticated: boolean; uid: string | null; handle: string | null; write: number }) {
  const liveToken = useLiveToken();
  /* Posts first: it is the one place on home where you write. */
  const [tab, setTab] = useState<"posts" | "feed" | "tx">("posts");
  const [bump, setBump] = useState(0);
  const posts = usePosts({ handle, skip: !handle }, bump);
  useEffect(() => {
    if (write > 0) setTab("posts");
  }, [write]);
  const [trades, setTrades] = useState<PublicTrade[] | null>(() => (uid ? recall(`home:trades:${uid}`, MINE_MS) : null));
  const [txs, setTxs] = useState<HistoryItem[] | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    if (!authenticated || !handle) return;
    void liveToken()
      .then((t) => fetchProfile(handle, t))
      .then((p) => {
        const t = p && p !== "missing" ? p.trades : [];
        if (p && uid) remember(`home:trades:${uid}`, t);
        setTrades(t);
      });
  }, [authenticated, handle, liveToken, uid]);
  useEffect(() => {
    if (!authenticated || tab !== "tx" || txs) return;
    void liveToken()
      .then((t) => fetchHistory(t))
      .then((r) => setTxs(r?.items ?? []));
  }, [authenticated, tab, txs, liveToken]);
  const meta = useTokenMeta(trades ? trades.map((t) => t.mint) : []);

  return (
    <div className="self-start rounded-2xl border border-line bg-panel">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2.5">
        {(
          [
            ["posts", "Posts"],
            ["feed", "Feed"],
            ["tx", "Transactions"],
          ] as const
        ).map(([k, t]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-2.5 py-1 font-sans text-[15px] font-semibold ${tab === k ? "text-champagne" : "text-mute hover:text-ash"}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === "posts" ? (
        <div className="p-3">
          <PostBox key={write} autoFocus={write > 0} onPosted={() => setBump((n) => n + 1)} />
          {authenticated && (
            <div className="mt-1 px-1">
              <PostList posts={handle ? posts : []} mine={handle} onChanged={() => setBump((n) => n + 1)} empty="Your posts show here, on your profile, and in the feed." />
            </div>
          )}
        </div>
      ) : !authenticated ? (
        <Empty>No activity yet</Empty>
      ) : tab === "feed" ? (
        trades == null ? (
          <Empty>Loading…</Empty>
        ) : trades.length === 0 ? (
          <Empty>No activity yet</Empty>
        ) : (
          <div className="p-2">
            {trades.map((t) => (
              <TradeRow key={t.id} t={t} meta={meta[t.mint]} now={now} showWho={false} />
            ))}
          </div>
        )
      ) : txs == null ? (
        <Empty>Loading…</Empty>
      ) : txs.length === 0 ? (
        <Empty>No transactions yet</Empty>
      ) : (
        txs.map((x) => (
          <a key={x.signature} href={solscanTx(x.signature)} target="_blank" rel="noreferrer" className="flex items-center justify-between px-4 py-2.5 font-sans text-[13.5px] hover:bg-white/[0.03]">
            <span className="capitalize text-champagne">{x.kind}</span>
            <span className={`${NUM} ${x.lamports >= 0 ? "text-up" : "text-down"}`} data-private>
              {(x.lamports / 1e9).toFixed(4)} SOL
            </span>
            <span className="text-mute">{since(x.at, now)}</span>
          </a>
        ))
      )}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-8 text-center font-sans text-[14px] text-mute">{children}</div>;
}
