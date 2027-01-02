"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { Avatar } from "@/components/trade/avatar";
import { useLoginModal } from "@/components/auth/login-modal";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { compactUsd, pct, since } from "@/lib/format";
import type { Comment, Post } from "@/lib/social/posts";
import { emitPosted, POSTED_EVENT } from "@/lib/social/traded";
import { recall, remember } from "@/lib/cache/screen-cache";

/**
 * WHERE A TRADER WRITES (31 Dec 2026, after a read of fomo's writing places).
 *
 *   PostBox   the box: on your profile (a thought, no coin) and on every
 *             coin's trading page (about that coin, stamped with its market
 *             cap when you wrote it — fomo's thesis card)
 *   PostList  the posts: a coin's posts on its page, a person's on their
 *             profile, everyone's in the feed
 *
 * Every post carries likes, comments, reposts and views, all real rows
 * (migrations/010-post-engagement.sql).
 */

const MAX = 3_000;

type Load = Post[] | null | "off";

/** Posts for one coin, one person, or everyone; refreshed when `bump` changes. */
export function usePosts(q: { mint?: string | null; handle?: string | null; skip?: boolean }, bump = 0): Load {
  const key = q.mint ? `mint=${q.mint}` : q.handle ? `handle=${q.handle}` : "";
  /* Opens with the list from the last visit, then re-reads it (lib/cache/screen-cache.ts). */
  const [posts, setPosts] = useState<Load>(() => recall<Post[]>(`posts:${key}`, 5 * 60_000));
  /* Anything written, deleted or reposted anywhere on the page refreshes
     every list, so the chart faces and the cards never disagree. */
  const [heard, setHeard] = useState(0);
  useEffect(() => {
    const on = () => setHeard((n) => n + 1);
    window.addEventListener(POSTED_EVENT, on);
    return () => window.removeEventListener(POSTED_EVENT, on);
  }, []);
  const skip = q.skip === true;
  const shownKey = useRef(key);
  useEffect(() => {
    if (skip) return setPosts([]);
    /* A new list (another person, another coin) opens with its own remembered
       posts or none, never the previous list's. */
    if (shownKey.current !== key) {
      shownKey.current = key;
      setPosts(recall<Post[]>(`posts:${key}`, 5 * 60_000));
    }
    let alive = true;
    fetch(`/api/social/posts${key ? `?${key}` : ""}`, { cache: "no-store" })
      .then(async (r) => {
        if (!alive) return;
        if (r.status === 503) return setPosts("off");
        if (!r.ok) return setPosts([]);
        const list = ((await r.json()) as { posts: Post[] }).posts;
        remember(`posts:${key}`, list);
        setPosts(list);
      })
      .catch(() => alive && setPosts([]));
    return () => {
      alive = false;
    };
  }, [key, bump, heard, skip]);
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
      emitPosted();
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
  useViews(Array.isArray(posts) ? posts : []);
  if (posts === null) return <p className="px-1 py-4 font-sans text-[13px] text-ash">Loading posts…</p>;
  if (posts === "off") return <p className="px-1 py-4 font-sans text-[13px] text-ash">Posting isn&apos;t set up on this server yet.</p>;
  if (posts.length === 0) return <p className="px-1 py-4 font-sans text-[13px] text-ash">{empty ?? "No posts yet."}</p>;
  return (
    <ul className="flex flex-col">
      {posts.map((p) => (
        <PostItem key={`${p.id}-${p.repostedBy ?? ""}`} p={p} priceNow={priceNow ?? null} mine={mine ?? null} onChanged={onChanged} showCoin={showCoin} />
      ))}
    </ul>
  );
}

/* ── one post ─────────────────────────────────────────────────────────── */

async function call(liveToken: () => Promise<string | null>, url: string, method: string, body?: unknown) {
  const token = await liveToken();
  return fetch(url, {
    method,
    headers: { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function PostItem({ p, priceNow, mine, onChanged, showCoin }: { p: Post; priceNow: number | null; mine: string | null; onChanged?: () => void; showCoin: boolean }) {
  const { authenticated } = usePrivy();
  const { open: openLogin } = useLoginModal();
  const liveToken = useLiveToken();
  /* Optimistic: the heart fills at once and the count follows; a failed
     request puts both back. */
  const [liked, setLiked] = useState(p.liked);
  const [likes, setLikes] = useState(p.likes);
  const [reposted, setReposted] = useState(p.reposted);
  const [reposts, setReposts] = useState(p.reposts);
  const [comments, setComments] = useState(p.comments);
  const [open, setOpen] = useState(false);
  const moved = priceNow && p.priceUsd ? ((priceNow - p.priceUsd) / p.priceUsd) * 100 : null;
  const own = mine === p.handle;

  const like = async () => {
    if (!authenticated) return openLogin();
    const on = !liked;
    setLiked(on);
    setLikes((n) => n + (on ? 1 : -1));
    const r = await call(liveToken, "/api/social/posts/act", "POST", { id: p.id, action: on ? "like" : "unlike" }).catch(() => null);
    if (!r?.ok) {
      setLiked(!on);
      setLikes((n) => n + (on ? -1 : 1));
    }
  };
  const repost = async () => {
    if (!authenticated) return openLogin();
    const on = !reposted;
    setReposted(on);
    setReposts((n) => n + (on ? 1 : -1));
    const r = await call(liveToken, "/api/social/posts/act", "POST", { id: p.id, action: on ? "repost" : "unrepost" }).catch(() => null);
    if (!r?.ok) {
      setReposted(!on);
      setReposts((n) => n + (on ? -1 : 1));
    } else emitPosted();
  };
  const manage = async (method: "PATCH" | "DELETE") => {
    await call(liveToken, method === "DELETE" ? `/api/social/posts?id=${p.id}` : "/api/social/posts", method, method === "PATCH" ? { id: p.id, pinned: !p.pinned } : undefined).catch(() => {});
    onChanged?.();
    emitPosted();
  };

  return (
    <li className="border-b border-line/70 py-3 last:border-b-0">
      {p.repostedBy && (
        <div className="mb-1 flex items-center gap-1.5 pl-[34px] font-sans text-[12px] text-ash">
          <RepostIcon className="size-3.5" />
          <Link href={`/u/${p.repostedBy}`} className="hover:text-champagne">@{p.repostedBy}</Link> reposted
        </div>
      )}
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
        {own && (
          <span className="ml-auto flex shrink-0 gap-2 font-sans text-[12px] text-ash">
            <button onClick={() => void manage("PATCH")} className="hover:text-champagne">{p.pinned ? "Unpin" : "Pin"}</button>
            <button onClick={() => void manage("DELETE")} className="hover:text-down">Delete</button>
          </span>
        )}
      </div>
      <p className="mt-1.5 whitespace-pre-wrap break-words pl-[34px] font-sans text-[14px] leading-snug text-champagne">{p.body}</p>
      {showCoin && p.mint && p.symbol && (
        <Link href={`/trade?mint=${p.mint}`} className="ml-[34px] mt-2 inline-block rounded-md border border-line px-2 py-0.5 font-sans text-[12px] text-ash hover:text-champagne">
          {p.symbol}
        </Link>
      )}
      <div className="mt-2 flex items-center gap-5 pl-[34px] font-sans text-[12.5px] text-ash">
        <button onClick={() => void like()} aria-pressed={liked} title={liked ? "Unlike" : "Like"} className={`flex items-center gap-1.5 ${liked ? "text-down" : "hover:text-champagne"}`}>
          <HeartIcon filled={liked} className="size-4" /> {likes}
        </button>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Comments" className={`flex items-center gap-1.5 ${open ? "text-champagne" : "hover:text-champagne"}`}>
          <BubbleIcon className="size-4" /> {comments}
        </button>
        <button
          onClick={() => void repost()}
          disabled={own}
          aria-pressed={reposted}
          title={own ? "Your own post" : reposted ? "Undo repost" : "Repost to the feed"}
          className={`flex items-center gap-1.5 disabled:opacity-40 ${reposted ? "text-up" : "hover:text-champagne"}`}
        >
          <RepostIcon className="size-4" /> {reposts}
        </button>
        <span className="flex items-center gap-1.5" title="Views: people who had it on screen">
          <EyeIcon className="size-4" /> {p.views}
        </span>
      </div>
      {open && <Comments postId={p.id} postAuthor={p.handle} mine={mine} onCount={setComments} />}
    </li>
  );
}

/* ── comments ─────────────────────────────────────────────────────────── */

function Comments({ postId, postAuthor, mine, onCount }: { postId: string; postAuthor: string; mine: string | null; onCount: (n: number) => void }) {
  const { authenticated } = usePrivy();
  const { open: openLogin } = useLoginModal();
  const liveToken = useLiveToken();
  const [list, setList] = useState<Comment[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch(`/api/social/posts/comments?post=${postId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { comments: [] }))
      .then((j: { comments: Comment[] }) => {
        setList(j.comments);
        onCount(j.comments.length);
      })
      .catch(() => setList([]));
  }, [postId, onCount]);
  useEffect(load, [load]);

  const send = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    const r = await call(liveToken, "/api/social/posts/comments", "POST", { post: postId, body: text }).catch(() => null);
    const j = r ? ((await r.json().catch(() => ({}))) as { error?: string }) : { error: "Couldn't reach Cipher." };
    setBusy(false);
    if (!r?.ok) return setError(j.error ?? "Couldn't comment.");
    setText("");
    load();
  };
  const remove = async (id: string) => {
    await call(liveToken, `/api/social/posts/comments?id=${id}`, "DELETE").catch(() => {});
    load();
  };

  return (
    <div className="ml-[34px] mt-2 border-l border-line pl-3">
      {list === null ? (
        <p className="py-1 font-sans text-[12.5px] text-ash">Loading comments…</p>
      ) : (
        list.map((c) => (
          <div key={c.id} className="py-1.5">
            <div className="flex items-center gap-2 font-sans text-[12px]">
              <Link href={`/u/${c.handle}`} className="font-semibold text-champagne">{c.displayName ?? c.handle}</Link>
              <span className="text-ash">{since(Math.floor(c.at / 1000), Date.now())} ago</span>
              {(mine === c.handle || mine === postAuthor) && (
                <button onClick={() => void remove(c.id)} className="ml-auto text-ash hover:text-down">Delete</button>
              )}
            </div>
            <p className="whitespace-pre-wrap break-words font-sans text-[13px] leading-snug text-champagne">{c.body}</p>
          </div>
        ))
      )}
      {authenticated ? (
        <div className="mt-1 flex items-center gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 1_000))}
            onKeyDown={(e) => e.key === "Enter" && void send()}
            placeholder="Write a comment…"
            className="min-w-0 flex-1 rounded-lg border border-line bg-transparent px-2.5 py-1.5 font-sans text-[13px] text-champagne outline-none placeholder:text-mute focus:border-ash"
          />
          <button onClick={() => void send()} disabled={busy || !text.trim()} className="font-sans text-[13px] font-semibold text-action disabled:opacity-40">
            Reply
          </button>
        </div>
      ) : (
        <button onClick={openLogin} className="mt-1 font-sans text-[12.5px] text-ash hover:text-champagne">Log in to comment</button>
      )}
      {error && <p className="mt-1 font-sans text-[12px] text-down">{error}</p>}
    </div>
  );
}

/* ── views ────────────────────────────────────────────────────────────── */

/* Each post is counted once per browser visit; the server counts it once
   per person ever, so this only saves requests. */
const seen = new Set<string>();

function anonId(): string {
  try {
    let id = window.localStorage.getItem("cipher:viewer");
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
      window.localStorage.setItem("cipher:viewer", id);
    }
    return id;
  } catch {
    return "";
  }
}

function useViews(posts: Post[]) {
  const liveToken = useLiveToken();
  const ids = posts.map((p) => p.id).filter((id) => !seen.has(id));
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    const fresh = key.split(",");
    fresh.forEach((id) => seen.add(id));
    void call(liveToken, "/api/social/posts/views", "POST", { ids: fresh, anon: anonId() }).catch(() => {});
  }, [key, liveToken]);
}

/* ── icons: drawn, one stroke weight ──────────────────────────────────── */

function HeartIcon({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M12 20s-7-4.4-9.2-8.6C1.3 8.4 3 5 6.4 5c2 0 3.2 1.1 3.9 2.2h3.4C14.4 6.1 15.6 5 17.6 5 21 5 22.7 8.4 21.2 11.4 19 15.6 12 20 12 20Z" />
    </svg>
  );
}
function BubbleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M4 5h16v11H9l-5 4Z" strokeLinejoin="round" />
    </svg>
  );
}
function RepostIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />
    </svg>
  );
}
function EyeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}
