"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { Avatar } from "@/components/trade/avatar";
import { useLoginModal } from "@/components/auth/login-modal";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { compactUsd, pct, since } from "@/lib/format";
import type { Post } from "@/lib/social/posts";

/**
 * WHERE A TRADER WRITES (31 Dec 2026, after a read of fomo's writing places).
 *
 *   PostBox   the box: on your profile (a thought, no coin) and on every
 *             coin's trading page (about that coin, stamped with its market
 *             cap when you wrote it — fomo's thesis card)
 *   PostList  the posts: a coin's posts on its page, a person's on their
 *             profile, everyone's in the feed
 *
 * No hearts and no comment counts: Cipher has neither yet, and a heart that
 * goes nowhere is a control that does nothing.
 */

const MAX = 3_000;

type Load = Post[] | null | "off";

/** Posts for one coin, one person, or everyone; refreshed when `bump` changes. */
export function usePosts(q: { mint?: string | null; handle?: string | null }, bump = 0): Load {
  const [posts, setPosts] = useState<Load>(null);
  const key = q.mint ? `mint=${q.mint}` : q.handle ? `handle=${q.handle}` : "";
  useEffect(() => {
    let alive = true;
    fetch(`/api/social/posts${key ? `?${key}` : ""}`, { cache: "no-store" })
      .then(async (r) => {
        if (!alive) return;
        if (r.status === 503) return setPosts("off");
        setPosts(r.ok ? ((await r.json()) as { posts: Post[] }).posts : []);
      })
      .catch(() => alive && setPosts([]));
    return () => {
      alive = false;
    };
  }, [key, bump]);
  return posts;
}

export function PostBox({
  mint = null,
  symbol = null,
  onPosted,
  autoFocus = false,
  placeholder,
}: {
  mint?: string | null;
  symbol?: string | null;
  onPosted?: (p: Post) => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const { authenticated } = usePrivy();
  const { open: openLogin } = useLoginModal();
  const liveToken = useLiveToken();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const token = await liveToken();
      const r = await fetch("/api/social/posts", {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ body: text, mint }),
      });
      const j = (await r.json().catch(() => ({}))) as { post?: Post; error?: string };
      if (!r.ok || !j.post) return setError(j.error ?? "Couldn't post. Try again.");
      setText("");
      onPosted?.(j.post);
    } catch {
      setError("Couldn't reach Cipher. Try again.");
    } finally {
      setBusy(false);
    }
  }, [busy, text, mint, liveToken, onPosted]);

  if (!authenticated) {
    return (
      <button onClick={openLogin} className="w-full rounded-xl border border-dashed border-line px-3 py-3 text-left font-sans text-[13px] text-ash hover:text-champagne">
        Log in to post{symbol ? ` about ${symbol}` : ""}
      </button>
    );
  }

  const left = MAX - text.length;
  return (
    <div className="rounded-xl border border-line p-2.5">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, MAX))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
        }}
        autoFocus={autoFocus}
        rows={3}
        placeholder={placeholder ?? (symbol ? `Why are you in ${symbol}? What do you see in it?` : "Share a thought, a trade, a milestone…")}
        className="block w-full resize-none bg-transparent font-sans text-[14px] leading-snug text-champagne outline-none placeholder:text-mute"
      />
      <div className="mt-2 flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate font-sans text-[12px] text-down">{error}</span>
        {text.length > MAX - 300 && <span className={`font-sans text-[12px] ${left < 50 ? "text-down" : "text-ash"}`}>{left}</span>}
        <button
          onClick={() => void send()}
          disabled={busy || !text.trim()}
          className="rounded-lg bg-[#f8f9fc] px-4 py-1.5 font-sans text-[13px] font-semibold text-[#121317] hover:bg-white disabled:opacity-40"
        >
          {busy ? "Posting…" : "Post"}
        </button>
      </div>
    </div>
  );
}

export function PostList({
  posts,
  priceNow,
  mine,
  onChanged,
  empty,
  showCoin = true,
}: {
  posts: Load;
  /** The coin's price now, on its own page: shows how far it moved since each post. */
  priceNow?: number | null;
  /** Your handle: your own posts get Pin and Delete. */
  mine?: string | null;
  onChanged?: () => void;
  empty?: string;
  showCoin?: boolean;
}) {
  const liveToken = useLiveToken();

  const act = async (method: "PATCH" | "DELETE", p: Post) => {
    const token = await liveToken();
    const headers: Record<string, string> = { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    await fetch(method === "DELETE" ? `/api/social/posts?id=${p.id}` : "/api/social/posts", {
      method,
      headers,
      body: method === "PATCH" ? JSON.stringify({ id: p.id, pinned: !p.pinned }) : undefined,
    }).catch(() => {});
    onChanged?.();
  };

  if (posts === null) return <p className="px-1 py-4 font-sans text-[13px] text-ash">Loading posts…</p>;
  if (posts === "off") return <p className="px-1 py-4 font-sans text-[13px] text-ash">Posting isn&apos;t set up on this server yet.</p>;
  if (posts.length === 0) return <p className="px-1 py-4 font-sans text-[13px] text-ash">{empty ?? "No posts yet."}</p>;

  return (
    <ul className="flex flex-col">
      {posts.map((p) => {
        const moved = priceNow && p.priceUsd ? ((priceNow - p.priceUsd) / p.priceUsd) * 100 : null;
        return (
          <li key={p.id} className="border-b border-line/70 py-3 last:border-b-0">
            <div className="flex items-center gap-2">
              <Link href={`/u/${p.handle}`} className="flex min-w-0 items-center gap-2">
                <Avatar who={p.handle} size={26} />
                <span className="truncate font-sans text-[13.5px] font-semibold text-champagne">{p.displayName ?? p.handle}</span>
              </Link>
              <span className="shrink-0 font-sans text-[12px] text-ash">
                {since(Math.floor(p.at / 1000), Date.now())} ago
                {p.capUsd != null && ` at ${compactUsd(p.capUsd)} MC`}
              </span>
              {moved !== null && (
                <span className={`shrink-0 font-sans text-[12px] ${moved >= 0 ? "text-up" : "text-down"}`} title="How far the price moved since this was posted">
                  {pct(moved)}
                </span>
              )}
              {p.pinned && <span className="shrink-0 font-sans text-[11px] text-ash">Pinned</span>}
              {mine === p.handle && (
                <span className="ml-auto flex shrink-0 gap-2 font-sans text-[12px] text-ash">
                  <button onClick={() => void act("PATCH", p)} className="hover:text-champagne">{p.pinned ? "Unpin" : "Pin"}</button>
                  <button onClick={() => void act("DELETE", p)} className="hover:text-down">Delete</button>
                </span>
              )}
            </div>
            <p className="mt-1.5 whitespace-pre-wrap break-words pl-[34px] font-sans text-[14px] leading-snug text-champagne">{p.body}</p>
            {showCoin && p.mint && p.symbol && (
              <Link href={`/trade?mint=${p.mint}`} className="ml-[34px] mt-2 inline-block rounded-md border border-line px-2 py-0.5 font-sans text-[12px] text-ash hover:text-champagne">
                {p.symbol}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
