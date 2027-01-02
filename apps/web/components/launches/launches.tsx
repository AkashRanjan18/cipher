"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { AppHeader } from "@/components/nav/app-header";
import { useLaunchFeed } from "./use-launch-feed";
import { useNow } from "@/components/trade/use-now";
import { PaperAccountProvider, usePaperAccount } from "@/lib/account/store";
import { fillPrice, positionOf, qtyForBudget } from "@/lib/account/paper";
import type { Bead } from "@/lib/beads/rows";
import { LANES, passes, ruleWords, sortBeads, sortsFor, SORTS, type Lane, type Rule } from "@/lib/launches/view";
import { money } from "@/lib/format";
import { ClimbMap } from "./climb-map";
import { type Holding } from "./coin-row";
import { PulseRow } from "./pulse-row";
import { DisplayDialog, FilterDialog, QuickDialog } from "./dialogs";
import { useLaunchSettings } from "./settings";

/**
 * LAUNCHES: the user's design of 29 Dec 2026 (Downloads/Cipher launches.html),
 * built on the same live feed as Beads.
 *
 *   top     title · one-tap buy amount · Edit
 *   map     "Who is climbing" (climb-map.tsx)
 *   bar     search · the filters in force · Pause · Sound · Display
 *   lanes   Just launched · Bonding · Graduation, each with its own sort
 *           and filter (coin-row.tsx, dialogs.tsx)
 *
 * The mockup ran on invented coins; this runs on Beads' (relay + Jupiter).
 * Its paper balance is the real paper account, so a one-tap buy here is the
 * same trade, at the same price check and fee, as one from the terminal.
 *
 * A lane holds still while the pointer is over it, or while paused, so a
 * coin never slides out from under a tap. New arrivals wait and are counted.
 */

export function Launches() {
  return (
    <PaperAccountProvider>
      <LaunchesBody />
    </PaperAccountProvider>
  );
}

const COLS = LANES.map((l) => l.col);

function LaunchesBody() {
  const feed = useLaunchFeed();
  const now = useNow(1000);
  const [s, update] = useLaunchSettings();
  const { account, hydrated, trade } = usePaperAccount();

  /* One search per lane, opened from the lane's own search button (31 Dec 2026). */
  const router = useRouter();
  const [find, setFind] = useState<[string, string, string]>(["", "", ""]);
  const [searching, setSearching] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [paused, setPaused] = useState(false);
  const [sound, setSound] = useState(false);
  const [onlyWatched, setOnlyWatched] = useState(false);
  const [over, setOver] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [tab, setTab] = useState<Lane>(1);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ kind: "filter"; lane: Lane } | { kind: "display" } | { kind: "quick" } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /* Rows drawn per lane. Hundreds of coins arrive; drawing them all, each
     ticking every second, would stall a phone. More load as you scroll. */
  /* The first paint draws a screenful per lane and the rest a moment later:
     drawing all 180 rows before showing anything held every switch to this
     page for half a second (measured 2 Jan 2027). */
  const [limit, setLimit] = useState<[number, number, number]>([FIRST, FIRST, FIRST]);
  useEffect(() => {
    const id = requestAnimationFrame(() =>
      startTransition(() => setLimit((p) => p.map((v) => Math.max(v, PAGE)) as typeof p)),
    );
    return () => cancelAnimationFrame(id);
  }, []);

  const say = (t: string) => setToast(t);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  /* ---- what each lane would show right now ---- */
  const clock = now ?? Date.now();
  const watch = useMemo(() => new Set(s.watch), [s.watch]);
  const hidden = useMemo(() => new Set(s.hidden), [s.hidden]);
  const live = useMemo(
    () =>
      COLS.map((col, i) => {
        const lane = i as Lane;
        const raw = find[i]!.trim();
        const q = raw.toLowerCase().replace(/^[$@]/, "");
        const list = feed[col].filter(
          (b) =>
            !hidden.has(b.mint) &&
            (!onlyWatched || watch.has(b.mint)) &&
            (!q || `${b.symbol} ${b.name} ${b.mint}`.toLowerCase().includes(q) || b.mint === raw) &&
            passes(b, lane, s.rules, clock),
        );
        return sortBeads(list, s.sort[lane], lane, clock);
      }),
    // `clock` moves every second; the lists only need to when the feed or a setting does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feed, hidden, watch, onlyWatched, find, s.rules, s.sort],
  );

  /* ---- holding still: a held lane keeps its order, with fresh figures ---- */
  const frozen = useRef<(string[] | null)[]>([null, null, null]);
  const shown = live.map((list, i) => {
    const held = paused || over[i];
    if (!held || !frozen.current[i]) {
      frozen.current[i] = list.map((b) => b.mint);
      return { list, waiting: 0, held };
    }
    const by = new Map(feed[COLS[i]!].map((b) => [b.mint, b]));
    const kept = frozen.current[i]!.map((m) => by.get(m)).filter((b): b is Bead => !!b && !hidden.has(b.mint));
    const seen = new Set(frozen.current[i]);
    return { list: kept, waiting: list.filter((b) => !seen.has(b.mint)).length, held };
  });

  /* ---- a soft blip for each new launch, if the trader turned sound on ---- */
  const known = useRef<Set<string> | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const blip = () => {
    try {
      audio.current ??= new AudioContext();
      const ac = audio.current;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.frequency.value = 660;
      g.gain.setValueAtTime(0.05, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.18);
      o.connect(g).connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + 0.2);
    } catch {}
  };
  useEffect(() => {
    const mints = feed.fresh.map((b) => b.mint);
    if (known.current && sound && mints.some((m) => !known.current!.has(m))) blip();
    known.current = new Set(mints);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.fresh]);

  /* ---- paper positions ---- */
  const holdingOf = (b: Bead): Holding | null => {
    const p = positionOf(account, b.mint);
    if (p.qty <= 0 || b.priceUsd === null) return null;
    const valueUsd = p.qty * b.priceUsd;
    return { valueUsd, pnlUsd: valueUsd - p.qty * p.costBasis };
  };
  const held = new Set(Object.keys(account.positions));

  const buy = async (b: Bead) => {
    if (busy.has(b.mint) || b.priceUsd === null) return;
    /* The lanes open with the board from a moment ago (screen-cache.ts);
       a buy waits for this visit's own read, never a remembered price. */
    if (!feed.current) return say("Prices are updating. Tap again in a second.");
    setBusy((p) => new Set(p).add(b.mint));
    try {
      const qty = qtyForBudget(s.size, fillPrice(b.priceUsd, "buy"), account.feeDiscount ?? 0, b.mint);
      const r = await trade({
        mint: b.mint,
        side: "buy",
        qty,
        mark: b.priceUsd,
        symbol: b.symbol,
        source: "ticket",
        depthUsd: b.liquidityUsd,
        slippageBps: Math.round(s.slip * 100),
      });
      say("refusal" in r ? r.refusal : `Bought ${b.symbol} for $${s.size}, including ${money(r.fill.feeUsd)} fee.`);
    } finally {
      setBusy((p) => {
        const n = new Set(p);
        n.delete(b.mint);
        return n;
      });
    }
  };

  const sellAll = async (b: Bead) => {
    const p = positionOf(account, b.mint);
    if (p.qty <= 0 || b.priceUsd === null) return;
    const r = await trade({ mint: b.mint, side: "sell", qty: p.qty, mark: b.priceUsd, symbol: b.symbol, source: "ticket", depthUsd: b.liquidityUsd });
    if ("refusal" in r) return say(r.refusal);
    const pl = r.fill.realisedUsd;
    say(`Sold all ${b.symbol}, ${pl < 0 ? "a loss of" : "a profit of"} ${money(Math.abs(pl))} after fee.`);
  };

  const toggleWatch = (m: string) => update((p) => ({ ...p, watch: p.watch.includes(m) ? p.watch.filter((x) => x !== m) : [...p.watch, m] }));
  const hide = (m: string) => {
    setOpen(null);
    update((p) => ({ ...p, hidden: [...p.hidden, m] }));
  };
  const copy = (m: string) =>
    navigator.clipboard.writeText(m).then(
      () => say("Address copied."),
      () => say(m),
    );

  /* A dot on the map is a coin too: clicking it opens its trading page
     (31 Dec 2026, the user). */
  const pick = (mint: string, _lane: Lane) => router.push(`/trade?mint=${mint}`);

  /* The map draws what the lanes draw, so a dot always has a row to open. */
  const mapCoins = shown.flatMap((l, i) => l.list.slice(0, limit[i]).map((b) => ({ b, lane: i as Lane })));
  const removeRule = (r: Rule) => update((p) => ({ ...p, rules: p.rules.filter((x) => x !== r) }));

  return (
    <div className="min-h-dvh pb-20 sm:pb-6">
      <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
        <AppHeader />

        {/* The page title and the all-lanes search were removed on the
            user's word (31 Dec 2026): the map sits right under the top bar,
            the page's switches and one-tap buy on its title line, and each
            lane has its own search. */}
        <ClimbMap
          coins={mapCoins}
          open={open}
          held={held}
          onPick={pick}
          right={
            <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2" aria-live="polite">
            {/* Only a failure is worth words here; a live feed says nothing. */}
            {feed.failed && <span className="font-sans text-[13.5px] text-down">Feed unreachable, retrying.</span>}
            {s.rules.map((r, i) => (
              <button key={i} onClick={() => removeRule(r)} aria-label={`Remove ${ruleWords(r)}`} className={`${PILL} text-champagne`}>
                {ruleWords(r)}
                <i className="ml-2 not-italic text-ash">✕</i>
              </button>
            ))}
            {onlyWatched ? (
              <button onClick={() => setOnlyWatched(false)} className={`${PILL} text-champagne`}>
                Only watched<i className="ml-2 not-italic text-ash">✕</i>
              </button>
            ) : (
              s.watch.length > 0 && (
                <button onClick={() => setOnlyWatched(true)} className={PILL}>
                  Show only watched
                </button>
              )
            )}
            {s.hidden.length > 0 && (
              <button onClick={() => update((p) => ({ ...p, hidden: [] }))} className={PILL}>
                Bring back hidden
              </button>
            )}
          </div>
          <button onClick={() => setPaused((p) => !p)} aria-pressed={paused} className={`${PILL} ${paused ? "bg-slate text-champagne" : ""}`}>
            {paused ? "Resume" : "Pause"}
          </button>
          <button
            onClick={() => {
              setSound((v) => !v);
              if (!sound) blip();
            }}
            aria-pressed={sound}
            className={`${PILL} ${sound ? "bg-slate text-champagne" : ""}`}
          >
            {sound ? "Sound on" : "Sound off"}
          </button>
          <button onClick={() => setDialog({ kind: "display" })} className={PILL}>
            Display
          </button>
          <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-line bg-panel px-3 pb-2.5 pt-2 sm:static sm:flex-wrap sm:justify-end sm:border-0 sm:bg-transparent sm:p-0">
            <span className="font-sans text-[13px] leading-tight text-ash sm:text-[15px]">
              One-tap buy
              <span className="block font-sans text-[12px] text-mute sm:inline sm:pl-2 sm:text-[13px]" data-private>
                {hydrated ? `${money(account.usdc)} paper` : "—"}
              </span>
            </span>
            <div className="flex rounded-full border border-line bg-panel p-1" role="group" aria-label="One-tap buy amount">
              {s.sizes.map((v) => (
                <button
                  key={v}
                  onClick={() => update((p) => ({ ...p, size: v }))}
                  aria-pressed={v === s.size}
                  className={`min-h-[36px] whitespace-nowrap rounded-full px-3 font-sans text-[14px] sm:px-4 ${
                    v === s.size ? "bg-slate font-semibold text-champagne" : "font-medium text-ash"
                  }`}
                >
                  ${v}
                </button>
              ))}
            </div>
            <button onClick={() => setDialog({ kind: "quick" })} className={PILL}>
              Edit
            </button>
          </div>
                    </div>
          }
        />

        {/* ── phone and tablet: one lane at a time ── */}
        <div className="flex rounded-full border border-line bg-panel p-1 min-[1080px]:hidden">
          {LANES.map((l, i) => (
            <button
              key={l.col}
              onClick={() => setTab(i as Lane)}
              aria-pressed={tab === i}
              className={`min-h-[38px] flex-1 rounded-full px-2 font-sans text-[13.5px] ${tab === i ? "bg-slate font-semibold text-champagne" : "font-medium text-ash"}`}
            >
              {l.title}
            </button>
          ))}
        </div>

        <main className="grid items-start gap-3.5 min-[1080px]:grid-cols-3">
          {LANES.map((l, i) => {
            const lane = i as Lane;
            const { list, waiting, held: still } = shown[i]!;
            const nRules = s.rules.filter((r) => r.lane === lane).length;
            return (
              <section key={l.col} className={`overflow-hidden rounded-2xl border border-line bg-panel ${tab === lane ? "" : "max-[1079px]:hidden"}`}>
                <div className="flex min-h-[48px] items-center gap-2 border-b border-hairline px-3.5 py-1.5">
                  <h2 className="whitespace-nowrap font-sans text-[16px] font-semibold text-champagne">{l.title}</h2>
                  <button
                    onClick={() => setSearching((p) => p.map((v, j) => (j === i ? !v : v)) as typeof p)}
                    aria-pressed={searching[i]}
                    aria-label={`Search ${l.title}`}
                    title={`Search ${l.title}`}
                    className={`grid size-8 shrink-0 place-items-center rounded-lg ${searching[i] || find[i] ? "bg-slate text-champagne" : "text-ash hover:text-champagne"}`}
                  >
                    <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                      <circle cx="6.5" cy="6.5" r="4.7" />
                      <path d="M10.2 10.2 14 14" />
                    </svg>
                  </button>
                  {searching[i] && (
                    <input
                      autoFocus
                      value={find[i]}
                      onChange={(e) => setFind((p) => p.map((v, j) => (j === i ? e.target.value : v)) as typeof p)}
                      onKeyDown={(e) => e.key === "Escape" && setSearching((p) => p.map((v, j) => (j === i ? false : v)) as typeof p)}
                      placeholder="Name or address"
                      aria-label={`Search ${l.title} by name or address`}
                      className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-slate px-2 font-sans text-[13.5px] text-champagne outline-none placeholder:text-ash focus:border-action"
                    />
                  )}
                  {/* No count here (the user's call, 29 Dec 2026). Only whether
                      the lane is holding still under the pointer. */}
                  <span className={`truncate font-sans text-[13px] text-ash ${searching[i] ? "hidden" : "mr-auto"}`}>{still ? (waiting ? "New coins waiting" : "Held still") : ""}</span>
                  <select
                    value={s.sort[lane]}
                    onChange={(e) =>
                      update((p) => {
                        const sort = [...p.sort] as typeof p.sort;
                        sort[lane] = e.target.value as (typeof sort)[number];
                        return { ...p, sort };
                      })
                    }
                    aria-label={`Sort ${l.title}`}
                    className="min-h-10 max-w-[124px] cursor-pointer bg-panel font-sans text-[14px] text-ash hover:text-champagne"
                  >
                    {sortsFor(lane).map((k) => (
                      <option key={k} value={k}>
                        {SORTS[k]}
                      </option>
                    ))}
                  </select>
                  <button onClick={() => setDialog({ kind: "filter", lane })} className="min-h-10 font-sans text-[14px] font-medium text-ash hover:text-champagne">
                    {nRules ? `Filter, ${nRules}` : "Filter"}
                  </button>
                </div>
                <div
                  className="min-[1080px]:h-[calc(100dvh-180px)] min-[1080px]:max-h-[980px] min-[1080px]:min-h-[560px] min-[1080px]:overflow-y-auto overflow-x-hidden [overflow-anchor:none] [scrollbar-width:thin]"
                  onPointerEnter={(e) => e.pointerType === "mouse" && setOver((p) => p.map((v, j) => (j === i ? true : v)) as typeof p)}
                  onPointerLeave={() => setOver((p) => p.map((v, j) => (j === i ? false : v)) as typeof p)}
                >
                  {list.length === 0 ? (
                    <p className="px-5 py-10 text-center font-sans text-[14px] text-ash">
                      {feed[l.col].length === 0 ? l.empty : "No coins match your filters right now."}
                    </p>
                  ) : (
                    list.slice(0, limit[i]).map((b) => (
                      <div key={b.mint} id={`coin-${b.mint}`}>
                        <PulseRow
                          b={b}
                          lane={lane}
                          now={now}
                          s={s}
                          open={open === b.mint}
                          holding={holdingOf(b)}
                          busy={busy.has(b.mint)}
                          watched={watch.has(b.mint)}
                          onToggle={() => setOpen((o) => (o === b.mint ? null : b.mint))}
                          onBuy={() => void buy(b)}
                          onSell={() => void sellAll(b)}
                          onWatch={() => toggleWatch(b.mint)}
                          onHide={() => hide(b.mint)}
                          onCopy={() => void copy(b.mint)}
                        />
                      </div>
                    ))
                  )}
                  {list.length > limit[i]! && (
                    <More onSeen={() => setLimit((p) => p.map((v, j) => (j === i ? v + PAGE : v)) as typeof p)}>
                      Show more
                    </More>
                  )}
                </div>
              </section>
            );
          })}
        </main>
      </div>

      {toast && (
        <div role="status" className="fixed bottom-[84px] left-1/2 z-30 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-2xl bg-champagne px-4 py-3 font-sans text-[14px] font-medium text-ink sm:bottom-6">
          {toast}
        </div>
      )}

      {dialog?.kind === "filter" && (
        <FilterDialog
          lane={dialog.lane}
          s={s}
          onClose={() => setDialog(null)}
          onSave={(rules) => {
            update((p) => ({ ...p, rules }));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "display" && (
        <DisplayDialog
          s={s}
          onClose={() => setDialog(null)}
          onSave={(n) => {
            update((p) => ({ ...p, ...n }));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "quick" && (
        <QuickDialog
          s={s}
          onClose={() => setDialog(null)}
          onSave={(n) => {
            update((p) => ({ ...p, ...n }));
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

const PAGE = 60;
const FIRST = 12;

/** Loads the next page when it scrolls into view; a button for keyboards and old browsers. */
function More({ onSeen, children }: { onSeen: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && seen.current(), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <button ref={ref} onClick={onSeen} className="block w-full py-4 text-center font-sans text-[13.5px] font-medium text-ash hover:text-champagne">
      {children}
    </button>
  );
}

const PILL =
  "min-h-9 whitespace-nowrap rounded-full border border-line px-3.5 font-sans text-[14px] font-medium text-ash hover:border-ash hover:text-champagne";
