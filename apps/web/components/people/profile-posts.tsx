"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/trade/avatar";
import { CoinMark } from "@/components/trade/coin-mark";
import type { TokenMeta } from "@/components/trade/use-token-meta";
import { marketByMint } from "@/lib/chain/markets";
import { hueOf } from "@/lib/social/identity";
import { agoLabel, type Trader, type TraderPost } from "@/lib/people/types";
import { DemoBadge, NUM, ProfitLine, signed, tone } from "./bits";
import { ChevronIcon, CloseIcon, CommentIcon, HeartIcon, PinIcon, PlayIcon, ShareIcon } from "./icons";

/**
 * THE POSTS TAB (27 Dec 2026, the user: "it should look like Instagram...
 * as sophisticated, and as easy as Instagram").
 *
 *   a grid of portrait tiles, three across, hairline gaps
 *   hover: likes and comments over the tile
 *   tap:   the post opens over the page — art on the left, the caption and
 *          the conversation on the right; arrows and ←/→ walk the grid
 *
 * Every tile is drawn from data (words, a trade, a profit line); none is a
 * stock image. Likes and comments on a demo trader are kept in this browser
 * only; a real user's posts show none, because cipher has no likes yet and a
 * heart that went nowhere would be a control that does nothing.
 */

type Meta = Record<string, TokenMeta>;

export function PostsTab({ t, meta }: { t: Trader; meta: Meta }) {
  const [open, setOpen] = useState<number | null>(null);
  /* Local engagement for demo posts: what you liked, what you wrote. */
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [mine, setMine] = useState<Record<string, { handle: string; text: string; agoMin: number }[]>>({});

  if (t.posts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center">
        <span className="grid size-16 place-items-center rounded-full border-2 border-champagne/80 text-champagne">
          <CommentIcon className="size-7" />
        </span>
        <p className="text-[22px] font-bold text-champagne">No posts yet</p>
        <p className="max-w-[300px] text-[13.5px] text-ash">Sentences they trade on with Sana show up here, next to the trade they placed.</p>
      </div>
    );
  }

  const post = open === null ? null : t.posts[open];
  return (
    <>
      <div className="grid grid-cols-3 gap-[3px] overflow-hidden rounded-[14px]">
        {t.posts.map((p, i) => {
          const comments = (p.comments?.length ?? 0) + (mine[p.id]?.length ?? 0);
          const likes = p.likes === null ? null : p.likes + (liked[p.id] ? 1 : 0);
          return (
            <button key={p.id} onClick={() => setOpen(i)} className="group relative block text-left" aria-label={`Open post: ${p.caption}`}>
              <PostArt p={p} t={t} meta={meta} />
              {p.pinned && <PinIcon className="absolute right-[4%] top-[4%] size-[clamp(14px,6%,20px)] text-champagne drop-shadow" />}
              {p.kind === "video" && <PlayIcon className="absolute right-[4%] top-[4%] size-[clamp(14px,6%,20px)] text-champagne drop-shadow" />}
              {likes !== null && (
                <span className="absolute inset-0 hidden items-center justify-center gap-6 bg-black/45 text-[15px] font-bold text-white sm:group-hover:flex">
                  <span className="flex items-center gap-1.5">
                    <HeartIcon filled className="size-5" />
                    <span className={NUM}>{likes.toLocaleString("en-US")}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CommentIcon filled className="size-5" />
                    <span className={NUM}>{comments}</span>
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      {post && open !== null && (
        <PostView
          p={post}
          t={t}
          meta={meta}
          liked={!!liked[post.id]}
          extra={mine[post.id] ?? []}
          onLike={() => setLiked((l) => ({ ...l, [post.id]: !l[post.id] }))}
          onComment={(text) =>
            setMine((m) => ({ ...m, [post.id]: [...(m[post.id] ?? []), { handle: "you", text, agoMin: 0 }] }))
          }
          onClose={() => setOpen(null)}
          onPrev={open > 0 ? () => setOpen(open - 1) : undefined}
          onNext={open < t.posts.length - 1 ? () => setOpen(open + 1) : undefined}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ art */

/**
 * One post's picture. Sized by its own width (container query units), so the
 * same drawing serves a 120px tile and a 600px open post.
 */
export function PostArt({ p, t, meta }: { p: TraderPost; t: Trader; meta: Meta }) {
  const hue = hueOf(t.handle);
  return (
    <div className="@container relative aspect-[4/5] w-full overflow-hidden bg-slate">
      {p.kind === "thought" && (
        <div
          className="absolute inset-0 flex flex-col justify-between p-[8cqw]"
          style={{
            background: `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${hue} 38%, transparent), transparent 65%), linear-gradient(165deg, #171922, #0b0c10)`,
          }}
        >
          <span className="text-[16cqw] font-bold leading-none text-champagne/25">“</span>
          <p className="line-clamp-6 text-[7.4cqw] font-semibold leading-[1.28] tracking-[-0.01em] text-champagne">{p.caption}</p>
          <span className="text-[4.4cqw] font-medium text-ash">@{t.handle}</span>
        </div>
      )}

      {p.kind === "trade" && p.trade && <TradeArt trade={p.trade} meta={meta} />}

      {p.kind === "chart" && p.chart && (
        <div className="absolute inset-0 flex flex-col bg-[linear-gradient(165deg,#13151c,#0a0b0f)] p-[8cqw]">
          <span className="text-[4.8cqw] font-medium text-ash">{p.chart.label}</span>
          <span className={`${NUM} mt-[1.5cqw] text-[12cqw] leading-none tracking-[-0.02em] ${tone(p.chart.totalUsd)}`}>{signed(p.chart.totalUsd)}</span>
          <span className="mt-[2cqw] text-[4.4cqw] text-ash">realised profit</span>
          <div className="absolute inset-x-0 bottom-0 h-[52%]">
            <ProfitLine points={p.chart.points} height={100} className="!h-full" />
          </div>
        </div>
      )}

      {p.kind === "photo" && p.media && (
        // eslint-disable-next-line @next/next/no-img-element -- user uploads come from storage, not the build
        <img src={p.media.url} alt={p.caption} className="absolute inset-0 size-full object-cover" />
      )}
      {p.kind === "video" && p.media && (
        <video src={p.media.url} poster={p.media.poster} muted loop playsInline className="absolute inset-0 size-full object-cover" />
      )}
    </div>
  );
}

function TradeArt({ trade, meta }: { trade: NonNullable<TraderPost["trade"]>; meta: Meta }) {
  const won = (trade.pnlPct ?? 0) >= 0;
  const sold = trade.side === "sell" && trade.pnlPct !== null;
  const listed = marketByMint(trade.mint);
  const glow = sold ? (won ? "var(--color-up)" : "var(--color-down)") : "var(--color-action)";
  return (
    <div
      className="absolute inset-0 flex flex-col p-[8cqw]"
      style={{
        background: `radial-gradient(90% 70% at 100% 100%, color-mix(in srgb, ${glow} 22%, transparent), transparent 70%), linear-gradient(165deg, #14161d, #0a0b0f)`,
      }}
    >
      <div className="flex items-center justify-between">
        <span className="flex min-w-0 items-center gap-[3cqw]">
          {/* 12cqw of the tile: CoinMark takes pixels, so it is scaled by CSS. */}
          <span className="size-[12cqw] shrink-0 [&>*]:!size-full [&>span]:!text-[5cqw]">
            <CoinMark symbol={trade.symbol} icon={meta[trade.mint]?.icon} hue={listed?.hue} glyph={listed?.glyph} size={48} />
          </span>
          <span className="truncate text-[6.4cqw] font-bold text-champagne">{trade.symbol}</span>
        </span>
        <span className="shrink-0 rounded-full bg-white/8 px-[3cqw] py-[1cqw] text-[3.8cqw] font-semibold text-ash">
          {trade.side === "sell" ? "Sold" : "Bought"}
        </span>
      </div>

      <div className="mt-auto">
        {sold ? (
          <>
            <span className={`${NUM} block text-[17cqw] leading-none tracking-[-0.03em] ${won ? "text-up" : "text-down"}`}>
              {won ? "+" : "−"}
              {Math.abs(trade.pnlPct ?? 0).toFixed(0)}%
            </span>
            <span className={`${NUM} mt-[3cqw] block text-[5.6cqw] text-champagne`}>
              {signed(trade.pnlUsd)}
              {trade.usd > 0 && <span className="font-medium text-ash"> on ${Math.round(trade.usd).toLocaleString("en-US")}</span>}
            </span>
          </>
        ) : (
          <span className={`${NUM} block text-[13cqw] leading-none tracking-[-0.02em] text-champagne`}>
            {trade.usd > 0 ? `$${Math.round(trade.usd).toLocaleString("en-US")}` : trade.symbol}
          </span>
        )}
      </div>
      <span className="mt-[5cqw] text-[3.8cqw] font-semibold tracking-[0.02em] text-mute">cipher</span>
    </div>
  );
}

/* ----------------------------------------------------------- open post */

function PostView({
  p,
  t,
  meta,
  liked,
  extra,
  onLike,
  onComment,
  onClose,
  onPrev,
  onNext,
}: {
  p: TraderPost;
  t: Trader;
  meta: Meta;
  liked: boolean;
  extra: { handle: string; text: string; agoMin: number }[];
  onLike: () => void;
  onComment: (text: string) => void;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const social = p.likes !== null;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") onPrev?.();
      if (e.key === "ArrowRight") onNext?.();
    };
    window.addEventListener("keydown", key);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = scroll;
    };
  }, [onClose, onPrev, onNext]);

  useEffect(() => setDraft(""), [p.id]);

  const share = () => {
    void navigator.clipboard?.writeText(`${location.origin}/u/${t.handle}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };
  /* Oldest first, as a conversation reads; your own replies land last. */
  const comments = [...[...(p.comments ?? [])].sort((a, b) => b.agoMin - a.agoMin), ...extra];
  const at = (min: number) => agoLabel(Math.max(1, Math.min(min, p.agoMin - 1)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-[2px] md:p-8" onClick={onClose} role="dialog" aria-modal>
      <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 z-10 hidden text-white/90 hover:text-white md:block">
        <CloseIcon className="size-7" />
      </button>
      {onPrev && (
        <button
          onClick={(e) => (e.stopPropagation(), onPrev())}
          aria-label="Previous post"
          className="absolute left-4 top-1/2 z-10 hidden size-9 -translate-y-1/2 rotate-180 place-items-center rounded-full bg-champagne text-ink hover:bg-white md:grid"
        >
          <ChevronIcon className="size-4" />
        </button>
      )}
      {onNext && (
        <button
          onClick={(e) => (e.stopPropagation(), onNext())}
          aria-label="Next post"
          className="absolute right-4 top-1/2 z-10 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-champagne text-ink hover:bg-white md:grid"
        >
          <ChevronIcon className="size-4" />
        </button>
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col overflow-y-auto bg-panel md:h-[min(86vh,720px)] md:max-w-[1040px] md:flex-row md:overflow-hidden md:rounded-[14px] md:border md:border-line"
      >
        {/* phone: a top bar with the way back */}
        <div className="flex items-center gap-3 border-b border-hairline px-4 py-3 md:hidden">
          <button onClick={onClose} aria-label="Back" className="rotate-180 text-champagne">
            <ChevronIcon className="size-5" />
          </button>
          <span className="text-[15px] font-bold text-champagne">Post</span>
        </div>

        <div className="shrink-0 md:h-full md:aspect-[4/5]">
          <div className="md:h-full [&>div]:md:h-full">
            <PostArt p={p} t={t} meta={meta} />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col md:min-w-[340px]">
          <div className="flex items-center gap-3 border-b border-hairline px-4 py-3">
            <Avatar who={t.handle} size={32} />
            <span className="text-[14px] font-bold text-champagne">{t.handle}</span>
            {t.demo && <DemoBadge />}
            {p.pinned && (
              <span className="ml-auto flex items-center gap-1 text-[12px] text-ash">
                <PinIcon className="size-3.5" /> Pinned
              </span>
            )}
          </div>

          <div className="flex-1 space-y-4 px-4 py-4 md:overflow-y-auto">
            <Line who={t.handle} text={p.caption} ago={agoLabel(p.agoMin)} />
            {p.trade && (
              <Link
                href={`/trade?mint=${p.trade.mint}`}
                className="ml-11 inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[12.5px] font-semibold text-champagne hover:bg-slate"
              >
                Open {p.trade.symbol} chart <ChevronIcon className="size-3.5" />
              </Link>
            )}
            {comments.map((c, i) => (
              <Line key={i} who={c.handle} text={c.text} ago={c.agoMin === 0 ? "now" : at(c.agoMin)} />
            ))}
            {social && comments.length === 0 && <p className="pl-11 text-[13px] text-mute">No comments yet.</p>}
          </div>

          <div className="border-t border-hairline px-4 pb-3 pt-2">
            {social && (
              <div className="flex items-center gap-4 py-1.5 text-champagne">
                <button onClick={onLike} aria-label={liked ? "Unlike" : "Like"} className={`transition-transform active:scale-90 ${liked ? "text-down" : "hover:text-ash"}`}>
                  <HeartIcon filled={liked} className="size-[26px]" />
                </button>
                <button onClick={() => document.getElementById("post-reply")?.focus()} aria-label="Comment" className="hover:text-ash">
                  <CommentIcon className="size-[25px]" />
                </button>
                <button onClick={share} aria-label="Copy link to profile" className="hover:text-ash">
                  <ShareIcon className="size-[24px]" />
                </button>
                {copied && <span className="text-[12px] text-ash">Link copied</span>}
              </div>
            )}
            {social && (
              <p className={`${NUM} text-[14px] text-champagne`}>
                {((p.likes ?? 0) + (liked ? 1 : 0)).toLocaleString("en-US")} likes
              </p>
            )}
            <p className="mt-0.5 text-[11.5px] text-ash">{agoLabel(p.agoMin)}</p>
            {social && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) onComment(draft.trim());
                  setDraft("");
                }}
                className="mt-3 flex items-center gap-2 border-t border-hairline pt-3"
              >
                <input
                  id="post-reply"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Add a comment…"
                  maxLength={280}
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-champagne placeholder:text-mute focus:outline-none"
                />
                <button disabled={!draft.trim()} className="text-[14px] font-bold text-action disabled:opacity-40">
                  Post
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Line({ who, text, ago }: { who: string; text: string; ago: string }) {
  return (
    <div className="flex gap-3">
      <Avatar who={who} size={32} />
      <div className="min-w-0 pt-0.5">
        <p className="text-[14px] leading-[1.45] text-champagne">
          {who === "you" ? (
            <b className="mr-1.5 font-bold">you</b>
          ) : (
            <Link href={`/u/${who}`} className="mr-1.5 font-bold hover:text-ash">
              {who}
            </Link>
          )}
          {text}
        </p>
        <p className="mt-1 text-[11.5px] text-ash">{ago}</p>
      </div>
    </div>
  );
}
