"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe, fetchProfile, follow, saveMe, type Me, type PublicProfile } from "@/lib/social/client";
import { useTokenMeta } from "@/components/trade/use-token-meta";
import { usePosts } from "@/components/social/posts";
import type { TraderPost } from "@/lib/people/types";
import { compactUsd } from "@/lib/format";
import { TraderProfile } from "@/components/people/trader-profile";
import { fromProfile } from "@/lib/people/source";
import { ReferralLevels } from "./referral-levels";
import { AppHeader } from "@/components/nav/app-header";

/**
 * A trader's public page.
 *
 * Every number on it is summed from their real fills, on the server. Nothing
 * ranks them against anyone: a leaderboard of own P&L selects for the lucky
 * (CLAUDE.md), and the ranking cipher will have — what a leader made OTHER
 * people — needs copy trading first.
 *
 * On YOUR OWN page it is also where you change your handle, choose to hide
 * your amounts, and find your referral link.
 */
export function ProfileView({ handle }: { handle: string }) {
  const { authenticated } = usePrivy();
  const liveToken = useLiveToken();
  const [data, setData] = useState<PublicProfile | "missing" | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const meta = useTokenMeta(data && data !== "missing" ? data.trades.map((t) => t.mint) : []);
  /* What they wrote (Post), shown first in their Posts grid. */
  const written = usePosts({ handle });

  /* Did the last load fail? A server error left this page on "Loading…" for
     good; it now says so and offers the retry. */
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const next = await fetchProfile(handle, await liveToken());
    setFailed(next === null);
    /* Keep what is already on screen through a failed refresh. */
    if (next !== null) setData(next);
  }, [handle, liveToken]);

  useEffect(() => {
    void load();
  }, [load, authenticated]);

  async function toggleFollow() {
    if (!data || data === "missing") return;
    setBusy(true);
    const error = await follow(await liveToken(), handle, !data.following);
    setBusy(false);
    if (error) setNote(error);
    else void load();
  }

  if (data === null) {
    return (
      <Shell>
        {failed ? (
          <p className="text-ash">
            This profile can&rsquo;t be reached right now.{" "}
            <button onClick={() => void load()} className="text-action hover:underline">
              Try again
            </button>
          </p>
        ) : (
          /* The shape of the profile, quietly, rather than a word. */
          <div className="flex items-center gap-6 sm:gap-16" aria-label="Loading profile">
            <span className="size-[92px] shrink-0 animate-pulse rounded-full bg-line sm:size-[150px]" />
            <span className="flex flex-col gap-3">
              <span className="h-5 w-40 animate-pulse rounded bg-line" />
              <span className="h-4 w-56 animate-pulse rounded bg-line/60" />
            </span>
          </div>
        )}
      </Shell>
    );
  }
  if (data === "missing") {
    return (
      <Shell>
        <p className="text-champagne">There is no @{handle} on cipher.</p>
      </Shell>
    );
  }

  /* The same page a demo trader gets (components/people), fed from the
     server's sums. Your own page adds your settings under the numbers. */
  const built = fromProfile(data, (m) => meta[m]?.symbol ?? `${m.slice(0, 4)}…`);
  const own: TraderPost[] = Array.isArray(written)
    ? written.map((p) => ({
        id: `post-${p.id}`,
        kind: "thought",
        caption: p.symbol ? `${p.body}\n\n$${p.symbol}${p.capUsd != null ? ` at ${compactUsd(p.capUsd)} MC` : ""}` : p.body,
        agoMin: Math.max(0, Math.round((Date.now() - p.at) / 60_000)),
        pinned: p.pinned,
        likes: null,
        comments: null,
      }))
    : [];
  /* Pinned first (theirs, then the profit line), then newest. */
  const trader = { ...built, posts: [...own.filter((p) => p.pinned), ...built.posts.filter((p) => p.pinned), ...own.filter((p) => !p.pinned), ...built.posts.filter((p) => !p.pinned)] };
  return (
    <TraderProfile
      t={trader}
      mine={data.mine}
      following={data.following}
      onFollow={authenticated && !busy ? () => void toggleFollow() : () => undefined}
      followLabel={!authenticated ? "Sign in to follow" : undefined}
      extra={
        <>
          {data.profile.hideAmounts && (
            <p className="px-1 text-[12px] text-ash">They hide their amounts: sizes and dollars are not shown.</p>
          )}
          {data.mine && <Settings onSaved={(h) => (h !== handle ? (window.location.href = `/u/${h}`) : void load())} />}
          {note && <p className="px-1 text-[12px] text-down">{note}</p>}
        </>
      }
    />
  );
}

/* While loading or missing, the same frame as every page: the top bar and
   the profile's width, so nothing jumps when it arrives. The old shell had
   no top bar and a "Back to the terminal" link, and flashed for a moment on
   every visit (31 Dec 2026, the user). */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1920px] flex-col gap-3 p-2 pb-16 sm:px-4 sm:pt-3">
      <AppHeader />
      <main className="mx-auto w-full max-w-[975px] px-3 pt-8 font-sans text-[14px] sm:px-6">{children}</main>
    </div>
  );
}

/**
 * Your own settings, on your own page. Everything is public by default,
 * amounts included (the user's call, 28 Sep 2026); hiding them is one switch.
 */
function Settings({ onSaved }: { onSaved: (handle: string) => void }) {
  const liveToken = useLiveToken();
  const [me, setMe] = useState<Me | null>(null);
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void liveToken()
      .then(fetchMe)
      .then((m) => {
        if (!m) return;
        setMe(m);
        setHandle(m.profile.handle);
        setName(m.profile.displayName ?? "");
      });
  }, [liveToken]);

  if (!me) return null;
  const link = `${window.location.origin}/?ref=${me.referral.code}`;

  async function save(patch: { handle?: string; displayName?: string | null; hideAmounts?: boolean }) {
    const r = await saveMe(await liveToken(), patch);
    if ("error" in r) {
      setNote(r.error);
      return;
    }
    setNote("Saved.");
    setMe((m) => (m ? { ...m, profile: r.profile } : m));
    onSaved(r.profile.handle);
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4 font-sans text-[13px]">
      <h2 className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ash">Your profile</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save({ handle, displayName: name || null });
        }}
        className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
      >
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-mute">Handle</span>
          <input
            id="profile-handle"
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase())}
            className="rounded-lg border border-line bg-slate px-2.5 py-1.5 text-champagne outline-none focus:border-action"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-mute">Display name</span>
          <input
            id="profile-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Optional"
            className="rounded-lg border border-line bg-slate px-2.5 py-1.5 text-champagne outline-none placeholder:text-mute focus:border-action"
          />
        </label>
        <button className="self-end rounded-lg bg-action px-4 py-1.5 font-semibold text-white">Save</button>
      </form>

      <label className="flex items-center gap-2 text-ash">
        <input
          id="profile-hide"
          type="checkbox"
          checked={me.profile.hideAmounts}
          onChange={(e) => void save({ hideAmounts: e.target.checked })}
        />
        Hide my amounts — others see what I traded and the percentage, not sizes or dollars
      </label>

      <div className="flex flex-col gap-1 border-t border-hairline pt-3">
        <span className="text-[11px] text-mute">Your referral link — friends who join with it pay 10% less in fees, and you earn a share of what they pay</span>
        <div className="flex gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-slate px-2.5 py-1.5 text-[12px] text-champagne">{link}</code>
          <button
            onClick={() => {
              navigator.clipboard.writeText(link).then(
                () => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                },
                () => setNote("Copy failed — select the link instead."),
              );
            }}
            className="rounded-lg border border-line px-3 text-[12px] text-ash hover:text-champagne"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <ReferralLevels referral={me.referral} />
      </div>
      {note && <p className="text-[12px] text-ash">{note}</p>}
    </section>
  );
}
