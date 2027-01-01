"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CoinMark } from "@/components/trade/coin-mark";
import { notionalForBudget } from "@/lib/account/paper";
import { displayCap } from "@/lib/chain/tokens";
import { compactUsd, money, units, usd } from "@/lib/format";
import { FLOWS } from "@/lib/landing/flows";
import type { Read } from "@/lib/landing/read";
import { sayHref } from "@/lib/social/say";
import { LadderResult } from "./ladder-result";

/**
 * The order types, read from left to right: the sentence, one box per order
 * Sana reads in it, and the result.
 *
 * Sentences and readings come from lib/landing/flows.ts, checked against the
 * real compiler by a test. The last card is worked out here from the coin's
 * live price with the same fee the terminal charges. A limit buy ends in a waiting order rather than a position,
 * because nothing has been bought yet.
 *
 * NOTHING HERE MOVES, at the user's request (20 Dec 2026). It used to type
 * itself, draw its arrows and change example every few seconds. Now it
 * changes only when someone picks an order type or types. Prices are read
 * once for the same reason: a figure that ticks is movement too.
 *
 * THE BAR IS REAL. Click it and type, and the same reader the terminal uses
 * reads the sentence as it is written (lib/landing/read.ts), with the same
 * questions and refusals. It places nothing: "Take it to the terminal" opens
 * the terminal with the sentence in the bar, unsent. The reader is a large
 * file, so it is only fetched when someone touches the bar.
 */
/* A pause in typing this long is read as the end of a thought. */
const READ_MS = 420;
const HINT = "buy $50 of BONK, stop at -20%";
const MOST = Math.max(...FLOWS.map((f) => f.orders.length));
const MINTS = [...new Set(FLOWS.map((f) => f.coin.mint))];

const TONE: Record<string, string> = {
  BUY: "text-(--up)",
  THEN: "text-(--cyan)",
  WHEN: "text-(--gold)",
  STOP: "text-(--down)",
};

/** What the row draws: one of the five, or a visitor's own sentence. */
type Shown = {
  say: string;
  orders: { label: string; value: string }[];
  coin: { symbol: string; mint: string };
  usd: number;
  /** A limit buy: this far under today's price, or at this price. */
  dropPct?: number;
  at?: number | null;
};

type Coin = { price: number; cap: number | null; icon: string | null };

export function Trade() {
  const [i, setI] = useState(0);
  const [coins, setCoins] = useState<Record<string, Coin>>({});
  /* Null until someone touches the bar; then exactly what they have typed. */
  const [own, setOwn] = useState<string | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const coinsRef = useRef(coins);
  coinsRef.current = coins;

  const mine: Shown | null =
    own !== null && read?.kind === "order"
      ? { say: own, orders: read.orders, coin: read.coin, usd: read.usd, at: read.at }
      : null;
  const flow: Shown = mine ?? FLOWS[i];
  const asking = own !== null && !mine;
  const coin = coins[flow.coin.mint] ?? null;

  const show = (n: number) => {
    setOwn(null);
    setRead(null);
    setI(n);
  };

  const extra = mine && !MINTS.includes(mine.coin.mint) ? mine.coin.mint : null;
  useEffect(() => {
    let alive = true;
    const mints = extra ? [...MINTS, extra] : MINTS;
    let id: ReturnType<typeof setTimeout> | undefined;
    /* Once, or again in 2 seconds while an answer is missing a coin: a
       visitor whose first request fails should not sit looking at dashes. */
    const load = async () => {
      const next: Record<string, Coin> = {};
      if (document.visibilityState === "visible") {
        try {
          const r = await fetch(`/api/beads?mints=${mints.join(",")}`);
          const j = r.ok ? await r.json() : null;
          for (const t of j?.tokens ?? []) {
            if (t.priceUsd > 0) next[t.mint] = { price: t.priceUsd, cap: displayCap(t), icon: t.icon ?? null };
          }
        } catch {
          /* Asked again below. */
        }
      }
      if (!alive) return;
      setCoins((was) => ({ ...was, ...next }));
      if (!mints.every((m) => next[m])) id = setTimeout(load, 2_000);
    };
    load();
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [extra]);

  /* Read the visitor's sentence a beat after they stop typing. */
  useEffect(() => {
    if (own === null) return;
    if (!own.trim()) {
      setRead(null);
      return;
    }
    let alive = true;
    const id = setTimeout(async () => {
      try {
        const [{ readSentence }, { loadRegistry }] = await Promise.all([
          import("@/lib/landing/read"),
          import("@/lib/market/use-registry"),
        ]);
        const { tokens } = await loadRegistry();
        if (!alive) return;
        setFailed(tokens.length === 0);
        if (tokens.length === 0) return;
        setRead(readSentence(own, tokens, (m) => coinsRef.current[m]?.price));
      } catch {
        if (alive) setFailed(true);
      }
    }, READ_MS);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [own]);

  const limit = flow.at ?? (flow.dropPct && coin ? coin.price * (1 - flow.dropPct / 100) : null);
  const waits = flow.dropPct !== undefined || (flow.at ?? null) !== null;

  const begin = () => {
    if (own !== null) return;
    setOwn("");
    setRead(null);
  };

  return (
    <div className="lg:flex lg:w-full lg:flex-col">
      {/* On a desktop the row fills what is left of the first screen and centres
          in it, so the sentence sits in the middle of it, with its arrows on the same line. */}
      <div className="lg:mt-6 lg:grid lg:flex-1 lg:items-center lg:grid-cols-[minmax(0,400px)_minmax(40px,1fr)_minmax(0,372px)_minmax(40px,1fr)_330px] lg:gap-x-5">
        {/* 1. The sentence, in Sana's white bar. Two lines tall always,
            so nothing moves between a short sentence and a long one. */}
        <div className="relative">
          <div
            className="m-tabs -mx-5 mb-3 flex gap-1 overflow-x-auto px-5 sm:mx-0 sm:px-0 lg:absolute lg:bottom-full lg:left-0 lg:mb-2.5 lg:w-max lg:overflow-visible lg:max-[1359px]:w-full lg:max-[1359px]:flex-wrap"
            role="group"
            aria-label="Order types"
          >
            {FLOWS.map((f, n) => (
              <button
                key={f.name}
                aria-pressed={own === null && n === i}
                onClick={() => show(n)}
                className={`h-10 shrink-0 rounded-lg px-3.5 text-[14px] lg:h-9 lg:px-3 font-medium transition-colors ${
                  own === null && n === i ? "bg-(--blue) text-white" : "text-[#c3cfee] hover:text-white"
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
          <label className="relative flex m-bar min-h-[84px] cursor-text items-center rounded-2xl bg-white px-5 py-3.5 text-[16.5px] leading-[1.45] text-[#0a1530]">
            {/* The text a size-matching twin holds the bar open with: the
              example, or the visitor's own words. */}
            <span className="relative block w-full">
              <span className="invisible block whitespace-pre-wrap break-words" aria-hidden="true">
                {own === null ? flow.say : own || HINT}
                {"\u200b"}
              </span>
              {own === null && (
                <span className="absolute inset-0" aria-hidden="true">
                  {flow.say}
                </span>
              )}
              <textarea
                ref={box}
                value={own ?? ""}
                onFocus={begin}
                onChange={(e) => setOwn(e.target.value.replace(/\n/g, " ").slice(0, 200))}
                onKeyDown={(e) => {
                  /* Enter means "read it", which has already happened. */
                  if (e.key === "Enter") e.preventDefault();
                  if (e.key === "Escape") {
                    e.currentTarget.blur();
                    show(i);
                  }
                }}
                placeholder={own === null ? "" : HINT}
                aria-label="Try an order. Nothing is placed."
                spellCheck={false}
                rows={1}
                className="m-own absolute inset-0 h-full w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-[#0a1530]/45"
              />
            </span>
          </label>
          <p className="mt-3 text-[13px] text-[#a9b7dc] lg:absolute lg:left-0 lg:top-full">
            {own === null ? "Live preview. Type your own order to try it." : "Preview only. No order is placed from this page."}
          </p>
        </div>

        <div className="m-arrow" data-on={!asking} aria-hidden="true" />

        {/* 2. What Sana read: one box per order. Room for the longest is kept. */}
        <dl className="flex flex-col gap-2 lg:justify-center" style={{ minHeight: MOST * 46 + (MOST - 1) * 8 }}>
          {asking && (
            <p
              aria-live="polite"
              className="rounded-lg border border-(--n-line) bg-[#0a1533] px-4 py-3.5 text-[14.5px] leading-normal text-(--n-text)"
            >
              {failed
                ? "The reader did not load. Check your connection, or open the terminal."
                : read?.kind === "say"
                  ? read.text
                  : own?.trim()
                    ? "Reading\u2026"
                    : "Say a coin, an amount, and how you want to get out."}
            </p>
          )}
          {!asking &&
            flow.orders.map((o, k) => (
              <div
                key={`${mine ? "own" : i}-${k}`}
                className="flex min-h-[46px] items-center gap-3 rounded-lg border border-(--n-line) bg-[#0a1533] px-3.5 py-1.5"
              >
                <dt className={`mono w-10 shrink-0 text-[12.5px] font-bold tracking-wider ${TONE[o.label]}`}>{o.label}</dt>
                <dd className="text-[14px] leading-snug">{o.value.replace("{limit}", limit === null ? "—" : usd(limit))}</dd>
              </div>
            ))}
        </dl>

        <div className="m-arrow" data-on={!asking} aria-hidden="true" />

        {/* 3. The result. */}
        <div className={`relative ${asking ? "invisible" : ""}`}>
          {waits ? (
            <Waiting flow={flow} coin={coin} at={limit} />
          ) : !mine && FLOWS[i].name === "Ladder" ? (
            <LadderResult
              position={<Position flow={flow} coin={coin} entry={coin?.price ?? null} />}
              orders={flow.orders}
              coin={coin}
              symbol={flow.coin.symbol}
              mint={flow.coin.mint}
              spend={flow.usd}
            />
          ) : (
            <Position flow={flow} coin={coin} entry={coin?.price ?? null} />
          )}
          <p className="mt-2.5 flex justify-between gap-3 text-[12.5px] text-(--n-mute) lg:absolute lg:inset-x-0 lg:top-full">
            <span>Preview at {flow.coin.symbol}&rsquo;s live price</span>
            <Link
              href={sayHref({ sentence: flow.say.trim(), mint: flow.coin.mint })}
              className="font-medium text-white hover:underline"
            >
              Open in terminal
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * The terminal's own cards (components/trade/positions.tsx, styled by .pnl in
 * globals.css), minus their Sell and Cancel buttons, which have nothing to act
 * on here. Dashes until a price arrives: never a placeholder number.
 */
function Position({ flow, coin, entry }: { flow: Shown; coin: Coin | null; entry: number | null }) {
  const { symbol, mint } = flow.coin;
  const invested = notionalForBudget(flow.usd, 0, mint);
  const qty = entry ? invested / entry : null;
  const value = qty !== null && coin ? qty * coin.price : null;
  const pnl = value === null ? null : value - invested;
  const down = pnl !== null && pnl < -0.005;
  return (
    <div className={`pnl ${down ? "is-down" : ""}`}>
      <div className="pnl__top">
        <div className="pnl__col min-w-0">
          <div className="pnl__value">{money(value)}</div>
          <div className="pnl__sub flex items-center gap-1.5">
            <CoinMark key={symbol} symbol={symbol} icon={coin?.icon} size={14} />
            <span className="truncate">
              {qty === null ? "—" : units(qty)} {symbol}
            </span>
          </div>
          <div className="pnl__sub pnl__sub--cap">{coin?.cap ? `${compactUsd(coin.cap)} MC` : "—"}</div>
        </div>
        <div className="pnl__col pnl__col--right">
          <div className="pnl__value pnl__value--gain">{pnl === null ? "—" : `${down ? "−" : "+"}${money(Math.abs(pnl))}`}</div>
          <div className="pnl__sub pnl__sub--gain">
            <svg className="pnl__caret" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
              <path d="M5 1.2 9.2 8.4H0.8z" />
            </svg>
            {pnl === null ? "—" : `${Math.abs((pnl / invested) * 100).toFixed(2)}%`}
          </div>
        </div>
      </div>
      <div className="pnl__rule" />
      <div className="pnl__foot">
        <Pair label="Avg. entry" value={usd(entry)} />
        <Pair label="Invested" value={money(invested)} />
      </div>
    </div>
  );
}

/** The terminal's Pending card for a resting buy. */
function Waiting({ flow, coin, at }: { flow: Shown; coin: Coin | null; at: number | null }) {
  const { symbol } = flow.coin;
  return (
    <div className="pnl">
      <div className="pnl__top">
        <div className="pnl__col min-w-0">
          <div className="pnl__value pnl__kind">Buy limit</div>
          <div className="pnl__sub flex items-center gap-1.5">
            <CoinMark key={symbol} symbol={symbol} icon={coin?.icon} size={20} />
            <span className="truncate">
              {at === null ? "—" : units(flow.usd / at)} {symbol}
            </span>
          </div>
        </div>
        <div className="pnl__col pnl__col--right">
          <div className="pnl__value">{usd(at)}</div>
          {coin?.cap && at !== null && <div className="pnl__sub">{compactUsd((coin.cap * at) / coin.price)} MC</div>}
          <div className="pnl__label">Trigger price</div>
        </div>
      </div>
      <div className="pnl__rule" />
      <div className="pnl__foot">
        <Pair label="Now" value={usd(coin?.price ?? null)} />
        <Pair label="Amount" value={money(flow.usd)} />
      </div>
    </div>
  );
}

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <div className="pnl__pair">
      <span className="pnl__label">{label}</span>
      <span className="pnl__stat">{value}</span>
    </div>
  );
}
