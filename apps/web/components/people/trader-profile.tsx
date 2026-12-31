"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AppHeader } from "@/components/nav/app-header";
import { Avatar } from "@/components/trade/avatar";
import { useTokenMeta } from "@/components/trade/use-token-meta";
import { hueOf } from "@/lib/social/identity";
import { holdLabel, winRate, type Trader } from "@/lib/people/types";
import { CopySheet, DemoBadge, NUM, signed, tone, useCopying } from "./bits";
import { ChartIcon, GridIcon } from "./icons";
import { PostsTab } from "./profile-posts";
import { TradesTab } from "./profile-trades";

/**
 * A TRADER'S PAGE, laid out like Instagram (27 Dec 2026, the user: "make the
 * profile look like instagram... as sophisticated, and as easy as it").
 *
 *   ┌ (photo)   handle  [Follow] [Copy trades]                  ┐
 *   │           12 posts   608 followers   24 following          │
 *   │           Name · bio · joined · holds                      │
 *   ├ Total profit │ Win rate │ Copiers │ Earned for copiers    ┤
 *   ├──────────── ▦ POSTS ──────── ↗ TRADES ─────────────────────┤
 *   └ the grid, or positions / closed / transactions            ┘
 *
 * One component for a demo trader, a real user, and your own page. On your
 * own page the buttons are Edit profile (which opens your settings, passed
 * in as `extra`) and Share profile.
 */
export function TraderProfile({
  t,
  mine = false,
  following = false,
  onFollow,
  followLabel,
  extra,
}: {
  t: Trader;
  mine?: boolean;
  following?: boolean;
  onFollow?: () => void;
  /** Overrides the Follow button's words ("Sign in to follow"). */
  followLabel?: string;
  extra?: ReactNode;
}) {
  const { plan, save } = useCopying(t.handle);
  const [sheet, setSheet] = useState(false);
  const [tab, setTab] = useState<"posts" | "trades">("posts");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  /* Demo follows are local: a real one goes through onFollow to the server. */
  const [localFollow, setLocalFollow] = useState(false);
  const isFollowing = onFollow ? following : localFollow;
  const followers = t.followers + (!onFollow && localFollow ? 1 : 0);
  const hue = hueOf(t.handle);

  /* Every coin the page draws, resolved once for icons and names. */
  const mints = useMemo(
    () => [
      ...t.positions.map((p) => p.mint),
      ...t.closed.map((c) => c.mint),
      ...t.recent.map((r) => r.mint),
      ...t.posts.flatMap((p) => (p.trade ? [p.trade.mint] : [])),
    ],
    [t],
  );
  const meta = useTokenMeta(mints);

  const share = () =>
    void navigator.clipboard?.writeText(`${location.origin}/u/${t.handle}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });

  const buttons = mine ? (
    <>
      <Btn onClick={() => setEditing((e) => !e)}>{editing ? "Done" : "Edit profile"}</Btn>
      <Btn onClick={share}>{copied ? "Link copied" : "Share profile"}</Btn>
    </>
  ) : (
    <>
      <Btn primary={!isFollowing} onClick={() => (onFollow ? onFollow() : setLocalFollow((f) => !f))}>
        {followLabel ?? (isFollowing ? "Following" : "Follow")}
      </Btn>
      <Btn onClick={() => setSheet(true)} tint={plan ? "up" : undefined}>
        {plan ? `Copying · $${plan.perTrade}` : "Copy trades"}
      </Btn>
    </>
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1920px] flex-col gap-3 p-2 pb-16 sm:px-4 sm:pt-3">
      <AppHeader />

      <main className="mx-auto w-full max-w-[975px]">
        {/* ---------------- header ---------------- */}
        <header className="flex items-center gap-6 px-3 pt-4 sm:gap-16 sm:px-6 sm:pt-8">
          <div
            className="shrink-0 rounded-full p-[3px]"
            style={{ background: `conic-gradient(from 210deg, ${hue}, color-mix(in srgb, ${hue} 25%, #f7f7f7), ${hue})` }}
          >
            {/* One disc scaled by CSS: two copies would share an SVG gradient id,
                and the hidden copy's gradient paints nothing. */}
            <div className="size-[88px] rounded-full bg-ink p-[4px] sm:size-[152px] [&>svg]:size-full">
              <Avatar who={t.handle} size={144} />
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h1 className="truncate text-[19px] font-semibold text-champagne sm:text-[21px]">{t.handle}</h1>
              {t.demo && <DemoBadge />}
              {mine && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">You</span>}
              <div className="hidden gap-2 sm:flex">{buttons}</div>
            </div>

            {/* the three counts: under the name on a computer, as columns on a phone */}
            <ul className="mt-3 flex gap-6 text-[15px] text-champagne sm:mt-5 sm:gap-10 max-sm:justify-between max-sm:pr-2">
              <Count n={t.posts.length} label="posts" />
              <Count n={followers} label="followers" />
              <Count n={t.following} label="following" />
            </ul>

            <div className="mt-5 hidden sm:block">
              <Bio t={t} />
            </div>
          </div>
        </header>

        <div className="mt-4 px-3 sm:hidden">
          <Bio t={t} />
          <div className="mt-4 grid grid-cols-2 gap-2">{buttons}</div>
        </div>

        {/* ---------------- the four numbers ---------------- */}
        <dl className="mx-3 mt-7 grid grid-cols-2 overflow-hidden rounded-[16px] border border-line bg-panel sm:mx-6 sm:mt-10 sm:grid-cols-4">
          <Stat label="Total profit" value={signed(t.earnedUsd)} cls={tone(t.earnedUsd)} />
          <Stat
            label="Win rate"
            value={t.trades ? `${Math.round(winRate(t))}%` : "—"}
            sub={t.trades ? `${t.wins} of ${t.trades} trades` : "no closed trades"}
          />
          <Stat
            label="Backers"
            value={t.copiers === null ? "—" : t.copiers.toLocaleString("en-US")}
            sub={t.copiers ? "copying right now" : undefined}
          />
          <Stat
            label="Earned for backers"
            value={signed(t.madeCopiersUsd)}
            cls={tone(t.madeCopiersUsd)}
            sub={t.feesEarnedUsd ? `${signed(t.feesEarnedUsd).slice(1)} in fees to ${t.handle}` : undefined}
          />
        </dl>

        {mine && editing && <div className="mx-3 mt-4 sm:mx-6">{extra}</div>}

        {/* ---------------- tabs ---------------- */}
        <nav className="mx-3 mt-8 flex justify-center gap-14 border-t border-line sm:mx-6 sm:gap-16" aria-label="Profile sections">
          {(
            [
              ["posts", "Posts", GridIcon],
              ["trades", "Trades", ChartIcon],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              aria-pressed={tab === k}
              className={`-mt-px flex items-center gap-2 border-t-2 py-4 text-[12.5px] font-semibold uppercase tracking-[0.08em] transition-colors ${
                tab === k ? "border-champagne text-champagne" : "border-transparent text-ash hover:text-champagne"
              }`}
            >
              <Icon className="size-[15px]" />
              {label}
            </button>
          ))}
        </nav>

        <div className="px-0 sm:px-6">{tab === "posts" ? <PostsTab t={t} meta={meta} /> : <TradesTab t={t} meta={meta} />}</div>
      </main>

      {sheet && <CopySheet t={t} plan={plan} onSave={save} onClose={() => setSheet(false)} />}
    </div>
  );
}

function Bio({ t }: { t: Trader }) {
  const meta = [t.joinedDaysAgo !== null && `Joined ${t.joinedDaysAgo}d ago`, t.avgHoldMin !== null && `holds ${holdLabel(t.avgHoldMin)} on average`].filter(Boolean);
  return (
    <div className="text-[14px] leading-[1.45]">
      <p className="font-semibold text-champagne">{t.name}</p>
      {t.bio && <p className="mt-0.5 max-w-[460px] text-champagne/90">{t.bio}</p>}
      {meta.length > 0 && <p className="mt-1 text-[13px] text-ash">{meta.join(" · ")}</p>}
    </div>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  return (
    <li className="flex items-baseline gap-1.5 max-sm:flex-col max-sm:items-center max-sm:gap-0">
      <b className={`${NUM} text-[16px] sm:text-[15.5px]`}>{n.toLocaleString("en-US")}</b>
      <span className="text-ash max-sm:text-[13px] sm:text-champagne/90">{label}</span>
    </li>
  );
}

function Btn({ children, onClick, primary, tint }: { children: ReactNode; onClick: () => void; primary?: boolean; tint?: "up" }) {
  return (
    <button
      onClick={onClick}
      className={`min-h-[34px] rounded-[10px] px-5 text-[13.5px] font-semibold transition-colors ${
        primary
          ? "bg-action text-white hover:bg-action/85"
          : tint === "up"
            ? "bg-up/12 text-up hover:bg-up/20"
            : "bg-slate text-champagne hover:bg-line"
      }`}
    >
      {children}
    </button>
  );
}

function Stat({ label, value, sub, cls = "text-champagne" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="border-line px-4 py-4 sm:px-5 [&:not(:last-child)]:sm:border-r max-sm:odd:border-r max-sm:[&:nth-child(-n+2)]:border-b">
      <dt className="text-[12.5px] text-ash">{label}</dt>
      <dd className={`${NUM} mt-1 text-[21px] tracking-[-0.01em] ${cls}`}>{value}</dd>
      {sub && <dd className="mt-0.5 truncate text-[11.5px] text-ash">{sub}</dd>}
    </div>
  );
}
