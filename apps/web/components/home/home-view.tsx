"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { AppHeader } from "@/components/nav/app-header";
import { useLoginModal } from "@/components/auth/login-modal";
import { Avatar } from "@/components/trade/avatar";
import { CoinMark } from "@/components/trade/coin-mark";
import { DemoBadge, NUM, ProfitLine, signed, tone } from "@/components/people/bits";
import { DepositDialog } from "@/components/live/deposit-dialog";
import { WithdrawDialog } from "@/components/account/withdraw-dialog";
import { RewardsDialog } from "@/components/account/rewards-dialog";
import { poll } from "@/components/trade/poll";
import { useTokenMeta } from "@/components/trade/use-token-meta";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchBalance, type WalletBalance } from "@/lib/wallet/client";
import { fetchMe } from "@/lib/social/client";
import { useTraders } from "@/lib/people/source";
import { WhatsNew } from "@/components/home/whats-new";
import { displayCap, type TokenInfo } from "@/lib/chain/tokens";
import { cipherVerified, merge, trending } from "@/lib/discover/rank";
import { marketByMint } from "@/lib/chain/markets";
import { compactUsd, money, pct, usd } from "@/lib/format";
import { useLiveRows } from "@/components/live-prices/use-relay-marks";

/**
 * HOME: what a trader sees the moment they log in (27 Dec 2026).
 *
 * fomo drops you on a coin, Axiom on a table, apes on a dashboard. Cipher's
 * answer leads with the two things only Cipher has — say a trade in plain
 * English, and leaders ranked on what they made other people — around the
 * three things every trader checks first: my money, what is moving, who is
 * winning.
 *
 *   hero       greeting · wallet value · Deposit / Withdraw  |  Sana: say a trade
 *   start      a three-step checklist, only until the first deposit and trade
 *   movers     the biggest movers of the last hour, one row of chips
 *   main       coins (Trending / Gainers / Verified)  ·  your holdings
 *   side       top leaders  ·  trading now  ·  invite
 *
 * Every number is real: the wallet from the chain, coins from Jupiter, the
 * leaders and their trades from Cipher (demo people only on localhost, badged).
 */

const SOL = "So11111111111111111111111111111111111111112";

const EXAMPLES = [
  "buy $25 of BONK",
  "buy $50 of WIF, stop loss at -30%",
  "sell half my BONK",
  "buy $100 of SOL, take profit at +50%",
];

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/* ───────────────────────────── data ───────────────────────────── */

/** Jupiter's top traded + top organic coins, the same pool Discover uses. */
function usePool() {
  const [s, set] = useState({ tokens: [] as TokenInfo[], loaded: false, failed: false });
  useEffect(() => {
    let alive = true;
    const get = (feed: string) =>
      fetch(`/api/discover?feed=${feed}&limit=100`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { tokens?: TokenInfo[] } | null) => b?.tokens ?? null)
        .catch(() => null);
    const load = async () => {
      const [a, b] = await Promise.all([get("traded"), get("organic")]);
      if (!alive) return;
      if (!a && !b) return set((p) => ({ ...p, loaded: true, failed: p.tokens.length === 0 }));
      set({ tokens: merge(a ?? [], b ?? []), loaded: true, failed: false });
    };
    void load();
    const stop = poll(load, 20_000);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return s;
}

function useWallet(enabled: boolean) {
  const liveToken = useLiveToken();
  const [b, setB] = useState<WalletBalance | null | "failed">(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const read = () =>
      void liveToken()
        .then(fetchBalance)
        .then((r) => alive && setB((was) => r ?? (was && was !== "failed" ? was : "failed")));
    read();
    const stop = poll(read, 30_000);
    return () => {
      alive = false;
      stop();
    };
  }, [enabled, liveToken]);
  return b;
}

/* ───────────────────────────── page ───────────────────────────── */

export function HomeView() {
  const { ready, authenticated, user } = usePrivy();
  const { open: openLogin } = useLoginModal();
  const liveToken = useLiveToken();
  const pool = usePool();
  const wallet = useWallet(authenticated);
  const { traders, demo } = useTraders();
  const [handle, setHandle] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"deposit" | "withdraw" | "rewards" | null>(null);

  useEffect(() => {
    if (!authenticated) return;
    void liveToken()
      .then(fetchMe)
      .then((m) => m && setHandle(m.profile.handle));
  }, [authenticated, liveToken]);

  const address =
    (user?.linkedAccounts.find((a) => a.type === "wallet" && a.chainType === "solana" && a.walletClientType === "privy") as
      | { address: string }
      | undefined)?.address ?? null;
  const name = user?.google?.name?.split(" ")[0] ?? (handle ? `@${handle}` : null);

  const held = wallet && wallet !== "failed" ? wallet : null;
  const funded = held ? held.sol > 0.001 || held.tokens.length > 0 : null;
  const traded = held ? held.tokens.length > 0 : null;

  return (
    <div className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
        <AppHeader />

        {/* ── hero: money on the left, Sana on the right ── */}
        <section className="grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card className="flex flex-col justify-between p-5">
            <div>
              <div className="font-sans text-[13px] font-semibold text-ash">
                {greeting()}
                {name ? `, ${name}` : ""}
              </div>
              {!ready ? (
                <div className="mt-3 h-10 w-40 animate-pulse rounded-lg bg-slate" />
              ) : !authenticated ? (
                <>
                  <div className="mt-2 font-sans text-[26px] font-bold leading-tight text-champagne">Say it. Cipher trades it.</div>
                  <p className="mt-1 font-sans text-[13px] text-ash">Log in to see your wallet, your coins and the leaders you copy.</p>
                </>
              ) : (
                <>
                  <div className="mt-1 font-sans text-[10px] font-bold uppercase tracking-[0.12em] text-mute">Your wallet</div>
                  <div className={`mt-0.5 text-[40px] leading-none text-champagne ${NUM}`} data-private>
                    {wallet == null ? "…" : held?.totalUsd != null ? money(held.totalUsd) : "—"}
                  </div>
                  <div className="mt-1.5 font-sans text-[12px] text-ash" data-private>
                    {wallet === "failed"
                      ? "Couldn't read your wallet. Retrying."
                      : held
                        ? `${held.sol.toFixed(3)} SOL${held.tokens.length ? ` · ${held.tokens.length} coin${held.tokens.length > 1 ? "s" : ""}` : ""}`
                        : ""}
                  </div>
                </>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {authenticated ? (
                <>
                  <button onClick={() => setDialog("deposit")} disabled={!address} className="rounded-xl bg-accent px-5 py-2.5 font-sans text-[13px] font-bold text-ink hover:brightness-110 disabled:opacity-40">
                    Deposit
                  </button>
                  <button onClick={() => setDialog("withdraw")} disabled={!address} className="rounded-xl border border-line px-5 py-2.5 font-sans text-[13px] font-bold text-champagne hover:border-ash disabled:opacity-40">
                    Withdraw
                  </button>
                  <Link href="/portfolio" className="rounded-xl px-3 py-2.5 font-sans text-[13px] font-bold text-ash hover:text-champagne">
                    Portfolio →
                  </Link>
                </>
              ) : (
                <button onClick={openLogin} className="rounded-xl bg-action px-5 py-2.5 font-sans text-[13px] font-bold text-white hover:brightness-110">
                  Log in
                </button>
              )}
            </div>
          </Card>

          <SayCard />
        </section>

        {authenticated && funded !== null && (!funded || !traded) && (
          <GetStarted funded={funded} traded={!!traded} onDeposit={() => setDialog("deposit")} />
        )}

        <Movers tokens={pool.tokens} />

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex min-w-0 flex-col gap-3">
            <Coins pool={pool} />
            {held && held.tokens.length > 0 && <Holdings wallet={held} />}
          </div>
          <aside className="flex min-w-0 flex-col gap-3">
            <TopLeaders traders={traders} demo={demo} />
            <TradingNow traders={traders} demo={demo} />
            {authenticated && <Invite onOpen={() => setDialog("rewards")} />}
            <WhatsNew />
          </aside>
        </div>
      </div>

      {dialog === "deposit" && address && <DepositDialog address={address} onClose={() => setDialog(null)} />}
      {dialog === "withdraw" && address && <WithdrawDialog address={address} onClose={() => setDialog(null)} />}
      {dialog === "rewards" && <RewardsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

/* ───────────────────────────── pieces ───────────────────────────── */

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-panel ${className}`}>{children}</section>;
}

function Head({ title, href, link }: { title: string; href?: string; link?: string }) {
  return (
    <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
      <h2 className="font-sans text-[14px] font-bold text-champagne">{title}</h2>
      {href && (
        <Link href={href} className="font-sans text-[12px] font-semibold text-ash hover:text-champagne">
          {link ?? "See all"} →
        </Link>
      )}
    </div>
  );
}

/** Sana on the home page: type a trade, land in the terminal with it in the bar, press Enter there. */
function SayCard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const go = (s: string) => {
    const t = s.trim();
    if (t) router.push(`/trade?ask=${encodeURIComponent(t)}`);
  };
  return (
    <Card className="flex flex-col justify-between p-5">
      <div>
        <div className="font-sans text-[10px] font-bold uppercase tracking-[0.12em] text-mute">Sana</div>
        <div className="mt-1 font-sans text-[22px] font-bold leading-tight text-champagne">What do you want to trade?</div>
        <p className="mt-1 font-sans text-[12.5px] text-ash">Say it in plain English: the coin, the amount, and when to get out.</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(text);
        }}
        className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-ink px-3 py-2 focus-within:border-ash"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="buy $50 of BONK, stop loss at -30%"
          className="min-w-0 flex-1 bg-transparent py-1.5 font-sans text-[14px] text-champagne outline-none placeholder:text-mute"
        />
        <button type="submit" disabled={!text.trim()} className="shrink-0 rounded-lg bg-action px-4 py-2 font-sans text-[12.5px] font-bold text-white disabled:opacity-40">
          Go
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {EXAMPLES.map((e) => (
          <button
            key={e}
            onClick={() => go(e)}
            className="rounded-full border border-hairline px-3 py-1 font-sans text-[11.5px] text-ash transition-colors hover:border-line hover:text-champagne"
          >
            {e}
          </button>
        ))}
      </div>
    </Card>
  );
}

function GetStarted({ funded, traded, onDeposit }: { funded: boolean; traded: boolean; onDeposit: () => void }) {
  const steps: [string, boolean, ReactNode][] = [
    ["Create your Cipher account", true, null],
    [
      "Add SOL to your wallet",
      funded,
      <button key="d" onClick={onDeposit} className="rounded-lg bg-accent px-3 py-1 font-sans text-[11.5px] font-bold text-ink">
        Deposit
      </button>,
    ],
    [
      "Make your first trade",
      traded,
      <Link key="t" href="/trade" className="rounded-lg border border-line px-3 py-1 font-sans text-[11.5px] font-bold text-champagne">
        Trade
      </Link>,
    ],
  ];
  const done = steps.filter((s) => s[1]).length;
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-sans text-[14px] font-bold text-champagne">Get started</h2>
        <span className="font-sans text-[12px] text-ash">{done} of 3 done</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate">
        <div className="h-full bg-action transition-[width]" style={{ width: `${(done / 3) * 100}%` }} />
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {steps.map(([label, ok, action], i) => (
          <li key={label} className="flex items-center justify-between gap-2 rounded-xl bg-slate/60 px-3 py-2.5">
            <span className="flex items-center gap-2 font-sans text-[12.5px] text-champagne">
              <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${ok ? "bg-up text-ink" : "border border-line text-ash"}`}>
                {ok ? "✓" : i + 1}
              </span>
              {label}
            </span>
            {!ok && action}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Movers({ tokens }: { tokens: TokenInfo[] }) {
  const movers = useMemo(
    () =>
      trending(tokens)
        .map((t) => ({ t, c: t.windows?.["1h"]?.priceChangePct ?? null }))
        .filter((x): x is { t: TokenInfo; c: number } => x.c != null)
        .sort((a, b) => Math.abs(b.c) - Math.abs(a.c))
        .slice(0, 8),
    [tokens],
  );
  /* Chosen on Jupiter's 1h figure, then shown at the live price. */
  const liveT = useLiveRows(useMemo(() => movers.map((m) => m.t), [movers]));
  const shown = movers.map((m, i) => ({ t: liveT[i], c: liveT[i].windows?.["1h"]?.priceChangePct ?? m.c }));
  if (movers.length === 0) return null;
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
      <span className="shrink-0 pl-1 font-sans text-[11px] font-bold uppercase tracking-[0.1em] text-mute">Moving · 1h</span>
      {shown.map(({ t, c }) => (
        <Link
          key={t.mint}
          href={`/trade?mint=${t.mint}`}
          className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-panel py-1 pl-1 pr-3 transition-colors hover:border-ash"
        >
          <Mark t={t} size={22} />
          <span className="font-sans text-[12px] font-bold text-champagne">{t.symbol}</span>
          <span className={`font-sans text-[12px] font-semibold tabular-nums ${c >= 0 ? "text-up" : "text-down"}`}>{pct(c)}</span>
        </Link>
      ))}
    </div>
  );
}

function Mark({ t, size = 28 }: { t: { mint: string; symbol: string; icon?: string | null }; size?: number }) {
  const listed = marketByMint(t.mint);
  return <CoinMark symbol={t.symbol} icon={t.icon ?? null} hue={listed?.hue} glyph={listed?.glyph} size={size} />;
}

type CoinTab = "trending" | "gainers" | "verified";

function Coins({ pool }: { pool: { tokens: TokenInfo[]; loaded: boolean; failed: boolean } }) {
  const [tab, setTab] = useState<CoinTab>("trending");
  const chosen = useMemo(() => {
    const t = trending(pool.tokens);
    if (tab === "verified") return cipherVerified(pool.tokens).slice(0, 10);
    if (tab === "gainers") return [...t].sort((a, b) => (b.change24h ?? -1e9) - (a.change24h ?? -1e9)).slice(0, 10);
    return t.slice(0, 10);
  }, [pool.tokens, tab]);
  const rows = useLiveRows(chosen);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3">
        <div className="flex gap-1">
          {(
            [
              ["trending", "Trending"],
              ["gainers", "Top gainers"],
              ["verified", "Verified"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-full px-3 py-1 font-sans text-[12.5px] font-bold transition-colors ${tab === k ? "bg-slate text-champagne" : "text-ash hover:text-champagne"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <Link href="/discover" className="font-sans text-[12px] font-semibold text-ash hover:text-champagne">
          All coins →
        </Link>
      </div>
      <div className="hidden grid-cols-[1.6fr_1fr_0.8fr_1fr_1fr_auto] gap-3 border-y border-hairline px-4 py-2 font-sans text-[10.5px] font-bold uppercase tracking-[0.08em] text-mute sm:grid">
        <span>Coin</span>
        <span className="text-right">Price</span>
        <span className="text-right">24h</span>
        <span className="text-right">Market cap</span>
        <span className="text-right">Volume 24h</span>
        <span className="w-14" />
      </div>
      {!pool.loaded ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-9 animate-pulse rounded-lg bg-slate/60" />
          ))}
        </div>
      ) : pool.failed ? (
        <p className="px-4 py-8 text-center font-sans text-[12.5px] text-down">Couldn&rsquo;t load coins. Retrying every 20 seconds.</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center font-sans text-[12.5px] text-ash">Nothing passes this list right now.</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {rows.map((t) => (
            <li key={t.mint}>
              <Link
                href={`/trade?mint=${t.mint}`}
                className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 transition-colors hover:bg-slate/50 sm:grid-cols-[1.6fr_1fr_0.8fr_1fr_1fr_auto]"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Mark t={t} />
                  <span className="min-w-0">
                    <span className="block truncate font-sans text-[13.5px] font-bold text-champagne">{t.symbol}</span>
                    <span className="block truncate font-sans text-[11px] text-mute">{t.name}</span>
                  </span>
                </span>
                <span className="text-right sm:hidden">
                  <span className="block font-sans text-[13px] font-semibold tabular-nums text-champagne">{usd(t.priceUsd)}</span>
                  <span className={`block font-sans text-[11.5px] font-semibold tabular-nums ${(t.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                    {t.change24h == null ? "—" : pct(t.change24h)}
                  </span>
                </span>
                <span className="hidden text-right font-sans text-[13px] font-semibold tabular-nums text-champagne sm:block">{usd(t.priceUsd)}</span>
                <span className={`hidden text-right font-sans text-[13px] font-semibold tabular-nums sm:block ${(t.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                  {t.change24h == null ? "—" : pct(t.change24h)}
                </span>
                <span className="hidden text-right font-sans text-[13px] tabular-nums text-ash sm:block">{compactUsd(displayCap(t))}</span>
                <span className="hidden text-right font-sans text-[13px] tabular-nums text-ash sm:block">{compactUsd(t.volume24hUsd)}</span>
                <span className="hidden w-14 rounded-lg bg-action/15 py-1 text-center font-sans text-[11.5px] font-bold text-action sm:block">Trade</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Holdings({ wallet }: { wallet: WalletBalance }) {
  const top = wallet.tokens.slice(0, 5);
  const meta = useTokenMeta(top.map((t) => t.mint));
  return (
    <Card>
      <Head title="Your coins" href="/portfolio" link="Portfolio" />
      <ul className="divide-y divide-hairline border-t border-hairline">
        {top.map((t) => {
          const m = meta[t.mint];
          const symbol = marketByMint(t.mint)?.symbol ?? m?.symbol ?? `${t.mint.slice(0, 4)}…`;
          return (
            <li key={t.mint}>
              <Link href={`/trade?mint=${t.mint}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate/50">
                <span className="flex items-center gap-2.5">
                  <Mark t={{ mint: t.mint, symbol, icon: m?.icon }} />
                  <span className="font-sans text-[13.5px] font-bold text-champagne">{symbol}</span>
                </span>
                <span className="font-sans text-[13px] font-semibold tabular-nums text-champagne" data-private>
                  {t.usd == null ? "No price" : money(t.usd)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function TopLeaders({ traders, demo }: { traders: ReturnType<typeof useTraders>["traders"]; demo: boolean }) {
  const top = useMemo(
    () => [...(traders ?? [])].sort((a, b) => (b.madeCopiersUsd ?? -1e12) - (a.madeCopiersUsd ?? -1e12)).slice(0, 5),
    [traders],
  );
  return (
    <Card>
      <div className="flex items-center justify-between px-4 pb-1 pt-3.5">
        <h2 className="flex items-center gap-2 font-sans text-[14px] font-bold text-champagne">
          Top leaders {demo && <DemoBadge />}
        </h2>
        <Link href="/traders" className="font-sans text-[12px] font-semibold text-ash hover:text-champagne">
          See all →
        </Link>
      </div>
      <p className="px-4 pb-2 font-sans text-[11.5px] text-mute">Ranked on what they made the people copying them.</p>
      {traders == null ? (
        <div className="space-y-2 px-4 pb-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-slate/60" />
          ))}
        </div>
      ) : top.length === 0 ? (
        <p className="px-4 pb-4 font-sans text-[12.5px] text-ash">No leaders yet. The first trader to make their backers money tops this list.</p>
      ) : (
        <ul className="border-t border-hairline">
          {top.map((t, i) => (
            <li key={t.handle}>
              <Link href={`/u/${t.handle}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate/50">
                <span className="w-4 font-sans text-[12px] font-bold text-mute">{i + 1}</span>
                <Avatar who={t.handle} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-sans text-[13px] font-bold text-champagne">{t.name}</span>
                  <span className="block truncate font-sans text-[11px] text-mute">
                    {t.copiers ?? 0} copying · {t.trades ? Math.round((t.wins / t.trades) * 100) : 0}% win rate
                  </span>
                </span>
                <span className="flex flex-col items-end">
                  <span className={`font-sans text-[13px] font-semibold tabular-nums ${tone(t.madeCopiersUsd)}`}>{signed(t.madeCopiersUsd)}</span>
                  {t.equity.length > 1 && <ProfitLine points={t.equity.slice(-20)} height={14} className="w-14" />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ago(min: number): string {
  if (min < 60) return `${Math.max(1, Math.round(min))}m`;
  if (min < 1440) return `${Math.round(min / 60)}h`;
  return `${Math.round(min / 1440)}d`;
}

function TradingNow({ traders, demo }: { traders: ReturnType<typeof useTraders>["traders"]; demo: boolean }) {
  const rows = useMemo(
    () =>
      (traders ?? [])
        .flatMap((t) => t.recent.map((r) => ({ t, r })))
        .sort((a, b) => a.r.agoMin - b.r.agoMin)
        .slice(0, 7),
    [traders],
  );
  return (
    <Card>
      <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <h2 className="flex items-center gap-2 font-sans text-[14px] font-bold text-champagne">
          <span className="size-1.5 rounded-full bg-up" />
          Leaders trading now {demo && <DemoBadge />}
        </h2>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 font-sans text-[12.5px] text-ash">No trades from leaders yet.</p>
      ) : (
        <ul className="border-t border-hairline">
          {rows.map(({ t, r }) => (
            <li key={`${t.handle}-${r.id}`}>
              <Link href={`/trade?mint=${r.mint}`} className="flex items-center gap-3 px-4 py-2 hover:bg-slate/50">
                <Avatar who={t.handle} size={26} />
                <span className="min-w-0 flex-1 truncate font-sans text-[12.5px] text-ash">
                  <b className="font-bold text-champagne">{t.name}</b>{" "}
                  <span className={r.side === "buy" ? "text-up" : "text-down"}>{r.side === "buy" ? "bought" : "sold"}</span>{" "}
                  <b className="font-bold text-champagne">{r.symbol}</b>
                </span>
                <span className="flex flex-col items-end">
                  <span className="font-sans text-[12.5px] font-semibold tabular-nums text-champagne">{money(r.usd)}</span>
                  <span className="font-sans text-[10.5px] text-mute">
                    {r.pnlPct != null && <span className={r.pnlPct >= 0 ? "text-up" : "text-down"}>{pct(r.pnlPct)} · </span>}
                    {ago(r.agoMin)} ago
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Invite({ onOpen }: { onOpen: () => void }) {
  return (
    <Card className="p-4">
      <h2 className="font-sans text-[14px] font-bold text-champagne">Invite friends, earn 30%</h2>
      <p className="mt-1 font-sans text-[12px] leading-relaxed text-ash">
        You earn 30% of the fees the people you invite pay. They get 10% off.
      </p>
      <button onClick={onOpen} className="mt-3 w-full rounded-xl border border-line py-2 font-sans text-[12.5px] font-bold text-champagne hover:border-ash">
        Get your link
      </button>
    </Card>
  );
}
