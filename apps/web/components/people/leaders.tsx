"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AppHeader } from "@/components/nav/app-header";
import { Avatar } from "@/components/trade/avatar";
import { FeedList } from "@/components/trade/rail";
import { useTraders } from "@/lib/people/source";
import { DEMO_TRADERS } from "@/lib/people/demo";
import { agoLabel, MIN_TRADES_FOR_RATE, winRate, type Trader } from "@/lib/people/types";
import { CopySheet, DemoBadge, NUM, ProfitLine, signed, tone, useCopying, WinBar } from "./bits";

/**
 * LEADERS, the user's page of 26 Dec 2026: two boards the user asked for and the
 * one cipher was founded on.
 *
 *   Top earners     ranked on the dollars a trader has made
 *   Win rate        ranked on the share of closed trades that made money,
 *                   10 of 20 is 50% — only from 20 closed trades, because
 *                   3 of 3 is luck, not a rate
 *   Made copiers    ranked on what copying them made OTHER people
 *                   (CLAUDE.md, the second differentiator)
 *
 *   ┌ podium: the top three, large ──────────────────────────────┐
 *   └ the rest as rows: rank · person · the board's number · bar ┘   live trades →
 */

type Board = "earned" | "winrate" | "copiers";

const BOARDS: { key: Board; label: string; about: string }[] = [
  { key: "earned", label: "Top earners", about: "Ranked on the dollars they have made, all time." },
  {
    key: "winrate",
    label: "Win rate",
    about: `Ranked on the share of closed trades that made money. ${MIN_TRADES_FOR_RATE} closed trades to qualify.`,
  },
  { key: "copiers", label: "Made backers", about: "Ranked on what copying them made other people. You cannot fake that." },
];

function rank(list: Trader[], board: Board): Trader[] {
  if (board === "winrate")
    return list
      .filter((t) => t.trades >= MIN_TRADES_FOR_RATE)
      .sort((a, b) => winRate(b) - winRate(a) || b.trades - a.trades);
  const key = board === "earned" ? "earnedUsd" : "madeCopiersUsd";
  return list.filter((t) => t[key] !== null).sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0));
}

export function Leaders() {
  const { traders, failed, demo } = useTraders();
  const [board, setBoard] = useState<Board>("earned");
  const [copying, setCopying] = useState<Trader | null>(null);
  const ranked = useMemo(() => (traders ? rank(traders, board) : null), [traders, board]);
  const about = BOARDS.find((b) => b.key === board)!.about;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1320px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
      <AppHeader />

      <div className="flex flex-wrap items-end justify-between gap-3 px-1 pt-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[26px] font-bold tracking-tight text-champagne">Leaderboard</h1>
            {demo && <DemoBadge />}
          </div>
          <p className="mt-0.5 text-[13px] text-ash">{about}</p>
        </div>
        <div role="tablist" className="flex rounded-full border border-line p-1">
          {BOARDS.map((b) => (
            <button
              key={b.key}
              role="tab"
              aria-selected={board === b.key}
              onClick={() => setBoard(b.key)}
              className={`min-h-[34px] rounded-full px-3.5 text-[13px] transition-colors sm:px-4 ${
                board === b.key ? "bg-slate font-semibold text-champagne" : "text-ash hover:text-champagne"
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_340px]">
        <main className="flex min-w-0 flex-col gap-3">
          {ranked === null ? (
            <Note>{failed ? "The leaderboard can't be reached right now. It retries by itself." : "Loading…"}</Note>
          ) : ranked.length === 0 ? (
            <Note>
              {board === "winrate"
                ? `Nobody has ${MIN_TRADES_FOR_RATE} closed trades yet. The board fills as people trade.`
                : "No leaders yet. The board fills the first time someone's trades make money."}
            </Note>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-3">
                {ranked.slice(0, 3).map((t, i) => (
                  <Podium key={t.handle} t={t} place={i + 1} board={board} onCopy={() => setCopying(t)} />
                ))}
              </div>
              {ranked.length > 3 && (
                <section className="overflow-hidden rounded-[18px] border border-line bg-panel">
                  <div className="hidden grid-cols-[44px_1.6fr_1fr_1fr_1fr_120px_88px] items-center gap-3 border-b border-hairline px-4 py-2.5 text-[11.5px] text-ash lg:grid">
                    <span>#</span>
                    <span>Trader</span>
                    <span className="text-right">Earned</span>
                    <span className="pl-3">Win rate</span>
                    <span className="text-right">Made backers</span>
                    <span>Profit line</span>
                    <span />
                  </div>
                  {ranked.slice(3).map((t, i) => (
                    <Line key={t.handle} t={t} place={i + 4} board={board} onCopy={() => setCopying(t)} />
                  ))}
                </section>
              )}
            </>
          )}
        </main>

        <aside className="flex min-h-0 flex-col overflow-hidden rounded-[18px] border border-line bg-panel xl:sticky xl:top-3 xl:max-h-[calc(100dvh-90px)]">
          <h2 className="flex items-center gap-2 border-b border-hairline px-4 py-3 text-[14px] font-semibold text-champagne">
            <span className="h-2 w-2 rounded-full bg-up" /> Leaders trading now
          </h2>
          <div className="min-h-0 flex-1 overflow-y-auto">{demo ? <DemoTape /> : <FeedList />}</div>
        </aside>
      </div>

      {copying && <CopyFor t={copying} onClose={() => setCopying(null)} />}
    </div>
  );
}

/** The number a board ranks on, written for that board. */
function Headline({ t, board, big = false }: { t: Trader; board: Board; big?: boolean }) {
  const size = big ? "text-[26px]" : "text-[14px]";
  if (board === "winrate")
    return (
      <span className={`${NUM} ${size} text-champagne`}>
        {Math.round(winRate(t))}%
        {big && <span className="ml-1.5 text-[13px] font-medium text-ash">{t.wins} of {t.trades} trades</span>}
      </span>
    );
  const n = board === "earned" ? t.earnedUsd : t.madeCopiersUsd;
  return <span className={`${NUM} ${size} ${tone(n)}`}>{signed(n)}</span>;
}

function Podium({ t, place, board, onCopy }: { t: Trader; place: number; board: Board; onCopy: () => void }) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[18px] border border-line bg-panel p-4 transition-colors hover:border-ash/40">
      <div className="flex items-start justify-between">
        <Link href={`/u/${t.handle}`} className="flex min-w-0 items-center gap-3">
          <span className="relative">
            <Avatar who={t.handle} size={48} />
            <span
              className={`absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border-2 border-panel text-[10.5px] font-bold ${
                place === 1 ? "bg-champagne text-ink" : "bg-slate text-champagne"
              }`}
            >
              {place}
            </span>
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-champagne">{t.name}</span>
            <span className="block truncate text-[12px] text-ash">@{t.handle}</span>
          </span>
        </Link>
      </div>
      <div className="mt-4">
        <Headline t={t} board={board} big />
      </div>
      <ProfitLine points={t.equity} height={44} className="mt-3" />
      <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px] text-ash">
        <div>
          <dt>Win rate</dt>
          <dd className={`${NUM} text-[13px] text-champagne`}>{t.trades ? `${Math.round(winRate(t))}%` : "—"}</dd>
        </div>
        <div>
          <dt>Backers</dt>
          <dd className={`${NUM} text-[13px] text-champagne`}>{t.copiers ?? "—"}</dd>
        </div>
        <div>
          <dt>Trades</dt>
          <dd className={`${NUM} text-[13px] text-champagne`}>{t.trades}</dd>
        </div>
      </dl>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href={`/u/${t.handle}`}
          className="grid min-h-[38px] place-items-center rounded-[12px] border border-line text-[13px] text-champagne transition-colors hover:border-ash/50"
        >
          Profile
        </Link>
        <CopyButton t={t} onCopy={onCopy} />
      </div>
    </article>
  );
}

function Line({ t, place, board, onCopy }: { t: Trader; place: number; board: Board; onCopy: () => void }) {
  return (
    <div className="grid grid-cols-[32px_1fr_auto] items-center gap-3 border-b border-hairline px-4 py-3 last:border-0 hover:bg-slate/30 lg:grid-cols-[44px_1.6fr_1fr_1fr_1fr_120px_88px]">
      <span className={`${NUM} text-[13px] text-ash`}>{place}</span>
      <Link href={`/u/${t.handle}`} className="flex min-w-0 items-center gap-2.5">
        <Avatar who={t.handle} size={34} />
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold text-champagne">{t.name}</span>
          <span className="block truncate text-[11.5px] text-ash">@{t.handle}</span>
        </span>
      </Link>
      {/* Phone: the board's own number only. */}
      <span className="text-right lg:hidden">
        <Headline t={t} board={board} />
      </span>
      <span className={`hidden text-right lg:block ${NUM} text-[14px] ${tone(t.earnedUsd)}`}>{signed(t.earnedUsd)}</span>
      <span className="hidden pl-3 lg:block">
        <WinBar t={t} />
      </span>
      <span className={`hidden text-right lg:block ${NUM} text-[14px] ${tone(t.madeCopiersUsd)}`}>{signed(t.madeCopiersUsd)}</span>
      <span className="hidden lg:block">
        <ProfitLine points={t.equity} height={26} />
      </span>
      <span className="hidden lg:block">
        <CopyButton t={t} onCopy={onCopy} small />
      </span>
    </div>
  );
}

function CopyButton({ t, onCopy, small = false }: { t: Trader; onCopy: () => void; small?: boolean }) {
  const { plan } = useCopying(t.handle);
  return (
    <button
      onClick={onCopy}
      className={`grid w-full place-items-center rounded-[12px] text-[13px] font-semibold transition-colors ${
        small ? "min-h-[32px]" : "min-h-[38px]"
      } ${
        plan
          ? "border border-up/50 text-up"
          : small
            ? "border border-line text-champagne hover:border-champagne/60"
            : "bg-champagne text-ink hover:bg-white"
      }`}
    >
      {plan ? "Copying" : "Copy"}
    </button>
  );
}

function CopyFor({ t, onClose }: { t: Trader; onClose: () => void }) {
  const { plan, save } = useCopying(t.handle);
  return <CopySheet t={t} plan={plan} onSave={save} onClose={onClose} />;
}

/** Every demo leader's recent trades, newest first: the board's heartbeat. */
function DemoTape() {
  const rows = useMemo(
    () =>
      DEMO_TRADERS.flatMap((t) => t.recent.slice(0, 6).map((r) => ({ t, r })))
        .sort((a, b) => a.r.agoMin - b.r.agoMin)
        .slice(0, 40),
    [],
  );
  return (
    <ul>
      {rows.map(({ t, r }) => (
        <li key={r.id} className="flex items-center gap-2.5 border-b border-hairline px-4 py-2.5 last:border-0">
          <Link href={`/u/${t.handle}`}>
            <Avatar who={t.handle} size={28} />
          </Link>
          <div className="min-w-0 flex-1 text-[12.5px]">
            <p className="truncate text-champagne">
              <Link href={`/u/${t.handle}`} className="font-semibold hover:underline">
                {t.name}
              </Link>{" "}
              <span className={r.side === "buy" ? "text-up" : "text-down"}>{r.side === "buy" ? "bought" : "sold"}</span>{" "}
              <Link href={`/trade?mint=${r.mint}`} className="font-semibold hover:underline">
                {r.symbol}
              </Link>
            </p>
            <p className="text-[11px] text-ash">{agoLabel(r.agoMin)}</p>
          </div>
          <div className="text-right">
            <p className={`${NUM} text-[12.5px] text-champagne`}>${r.usd.toLocaleString("en-US")}</p>
            {r.pnlPct !== null && (
              <p className={`${NUM} text-[11px] ${r.pnlPct >= 0 ? "text-up" : "text-down"}`}>
                {r.pnlPct >= 0 ? "+" : "−"}
                {Math.abs(r.pnlPct).toFixed(1)}%
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[18px] border border-line bg-panel px-4 py-10 text-center text-[13px] text-ash">{children}</p>;
}
