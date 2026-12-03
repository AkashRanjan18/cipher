"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { Candle, Interval } from "@/lib/market";
import { MARKETS, SYMBOL, intervalSeconds, subscribeCandles, marketOf, type MarketDef } from "@/lib/market";
import { usd, money } from "@/lib/format";
import { PaperAccountProvider, usePaperAccount, OPENING_DEPOSIT } from "@/lib/account/store";
import { TriggerProvider, useTriggers } from "@/lib/triggers/store";
import { mintFor, marketByMint } from "@/lib/chain/markets";
import { displayCap, looksLikeMint } from "@/lib/chain/tokens";
import { useTokenInfo } from "./use-token-info";
import { SolPriceProvider, useSolPrices } from "./sol-prices";
import { PriceChart } from "./price-chart";
import { SidePanel } from "./side-panel";
import { ChartHeader } from "./chart-header";
import { MarketSearch } from "./market-search";
import { StatusBar } from "./status-bar";
import { useMajors } from "./use-majors";
import { Scroller } from "@/components/ui/scroller";
import { AccountMenu } from "@/components/auth/account-menu";
import { NotificationBell } from "@/components/auth/notification-bell";
import { PhoneShell } from "@/components/trade/phone-shell";
import { usePhone } from "@/lib/ui/use-phone";
import { SettingsMenu } from "./settings-menu";
import { TokenTabs } from "./token-tabs";
import { Ticket } from "./ticket";
import { AboutToken } from "./about-token";
import { Positions } from "./positions";
import { factor, scaleCandles, supplyOf, type Denom } from "@/lib/chain/denom";
import { browserZone } from "@/lib/tz";
import { Sana, SanaMark } from "./sana";
import { SAY_EVENT, sayInSana, sayOf } from "@/lib/social/say";
import { logSay } from "@/lib/social/client";
import { useLiveToken } from "@/lib/auth/use-live-token";

/**
 * The terminal shell.
 *
 * Layout is fomo's: header with a centred search, a three-column body (market
 * navigator, chart, ticket), and a status bar carrying live prices along the
 * bottom. The social layer is never a tab you go to — it sits beside the chart
 * the whole time, which is the arrangement that makes the design work.
 *
 * The right column is cipher's and stays cipher's: the ticket, the flow panel,
 * and Sana along the bottom. That is where the product differs, so that is
 * where the layout should.
 *
 * This component owns the five things that change without a navigation: the
 * MARKET, the interval, the candle set, the live price, and the layout split.
 * Everything else is a child. The market lives here rather than in the panel
 * that selects it because the chart, the header, the ticket and the websocket
 * all read it — a panel owning it would have to push it up through three
 * components on every click.
 */
/**
 * IS THE SERVER'S SERIES STILL THE CURRENT ONE?
 *
 * The page is server-rendered so the chart arrives already drawn, and the
 * client then refused to refetch what the server had just sent — reasonable,
 * until the thing that sent it is a CDN. /trade sat in Vercel's route cache
 * and a visitor on 21 Oct was handed the copy built on 18 Oct: seventy-four
 * hours of bars that were never requested, because the client believed a
 * payload it had no way to date. The only moving thing on screen was the live
 * price, folded onto a bar from three days earlier and floating six dollars
 * above the series it belonged to.
 *
 * So the payload is dated rather than trusted. The newest bar is the one
 * still forming, so under normal service it is less than one interval old;
 * anything past that means a bar is missing and the series is refetched. A
 * false positive — a token so quiet the provider has not opened the new
 * bucket yet — costs exactly one request, which is the right side to be
 * wrong on.
 */
/**
 * HOW OFTEN THE SERIES IS ASKED FOR AGAIN.
 *
 * It was never asked for again. The chart fetched its candles on mount and
 * that was the last request it ever made — so an open terminal drew the same
 * bars for as long as it stayed open, and the only moving thing on the whole
 * pane was the forming bar's close, nudged by the five-second price poll.
 * That is a candle a few pixels tall changing by cents: on screen,
 * indistinguishable from frozen. Refreshing the page looked like it "fixed"
 * the chart because a refresh was the only way new bars had ever arrived.
 *
 * Twenty seconds matches the server's candle cache exactly, so between two
 * polls there is nothing new upstream to ask for — the request is collapsed
 * before it leaves the deployment.
 */
const SERIES_EVERY_MS = 20_000;

function current(candles: Candle[], interval: Interval): boolean {
  const newest = candles[candles.length - 1]?.time ?? 0;
  if (!newest) return false;
  return Date.now() / 1000 - newest <= intervalSeconds(interval);
}

export function Terminal(props: {
  initial: Candle[];
  initialInterval: Interval;
  /** Which market opens. A mint on Solana, or a Binance pair for a chart. */
  initialSymbol: string;
}) {
  /*
   * The provider wraps the body rather than sitting inside it, because a
   * component cannot consume a context it provides in the same render — and
   * the header needs the balance.
   */
  return (
    <PaperAccountProvider>
      <SolPriceProvider>
        <TerminalBody {...props} />
      </SolPriceProvider>
    </PaperAccountProvider>
  );
}

function TerminalBody({
  initialSymbol,
  initial,
  initialInterval,
}: {
  initial: Candle[];
  initialInterval: Interval;
  initialSymbol: string;
}) {
  /*
   * Opens on whatever the page chose — the SOL mint, not the Binance pair.
   * Defaulting to SYMBOL here is what made the header and the market list
   * disagree on SOL's price: two venues, one coin, six cents apart.
   */
  const [symbol, setSymbol] = useState<string>(initialSymbol);
  const [interval, setInterval] = useState<Interval>(initialInterval);
  const [candles, setCandles] = useState<Candle[]>(initial);
  const [live, setLive] = useState<number | undefined>(undefined);
  const [depth, setDepth] = useState<number | null>(null);
  const [split, setSplit] = useState<"bottom" | "right">("bottom");

  /*
   * Height of the fills panel, dragged by the divider above it.
   *
   * Held here rather than inside TokenTabs because the chart is its sibling —
   * the pixels the panel gains are pixels the chart loses, and a child cannot
   * resize its sibling. The chart is flex-1 and simply takes what is left.
   */
  /* 150 was right for the old five-line fill table. A holders row is a
     38px avatar with a two-line stack beside it, so at 150 the first row
     was cut through the middle — a table whose first row is clipped reads
     as broken rather than as scrollable. */
  const [lowerH, setLowerH] = useState(232);
  const dragging = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  /* Bumped to reframe the chart from outside it — see PriceChart.resetSignal. */
  const [chartReset, setChartReset] = useState(0);
  /* Price or market cap. One constant multiplies the series; see denom.ts. */
  const [denom, setDenom] = useState<Denom>("price");
  /*
   * NULL UNTIL THE BROWSER SAYS.
   *
   * The server has no time zone worth reading — it has the deployment's —
   * so picking one during SSR would render an axis in Virginia's clock and
   * then move every bar on hydration. Null renders nothing and the effect
   * below fills it on the first client frame.
   */
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => setZone(browserZone()), []);
  /*
   * Sana, folded.
   *
   * Held here rather than inside Sana because folding changes the layout
   * AROUND the bar — the chart panel grows into the space it leaves — and a
   * component cannot resize its own sibling.
   */
  const [sanaFolded, setSanaFolded] = useState(false);
  const phone = usePhone();
  const [pending, startTransition] = useTransition();
  /* Stable by construction (use-live-token.ts), so the []-deps effect below
     may hold it — CLAUDE.md's rule about callbacks on an empty dep list. */
  const liveToken = useLiveToken();

  /*
   * "Use this order" (lib/social/say.ts). The terminal's half is the layout:
   * open that coin and unfold the bar. Sana's half is the words.
   *
   * It also arrives by URL — /trade?m=<mint>&say=<sentence> — from a profile,
   * which is another page. Read once on arrival, re-sent as the same event,
   * then removed from the address so a refresh does not say it again.
   */
  useEffect(() => {
    const onSay = (e: Event) => {
      const say = sayOf(e);
      if (!say) return;
      if (looksLikeMint(say.mint)) setSymbol(say.mint);
      setSanaFolded(false);
    };
    window.addEventListener(SAY_EVENT, onSay);

    const q = new URLSearchParams(window.location.search);
    const sentence = q.get("say");
    const mint = q.get("m");
    if (sentence && mint) {
      window.history.replaceState(null, "", window.location.pathname);
      /* `by` and `f` come from sayHref: a sentence lifted on a profile page
         has to credit its author exactly as one lifted in the feed does, or
         where you happened to be standing decides whether it counts. */
      const say = {
        sentence: sentence.slice(0, 300),
        mint,
        from: q.get("by"),
        fillId: q.get("f"),
      };
      void liveToken().then((t) => logSay(t, say));
      sayInSana(say);
    }
    return () => window.removeEventListener(SAY_EVENT, onSay);
  }, []);

  /*
   * THE OPEN MARKET IS NOW EITHER A BINANCE PAIR OR A SOLANA MINT.
   *
   * The left panel lists the whole chain, so `symbol` stopped being one of
   * fourteen strings the moment a row in Trending became clickable. Every
   * Binance-shaped thing below — the websocket, the book depth, `marketOf` —
   * has to know which it is holding, because `marketOf` does not fail on an
   * unknown key: it returns MARKETS[0], so a mint would silently render as
   * BTC. A chart header naming the wrong coin is the exact class of bug this
   * codebase keeps deciding is unacceptable.
   */
  const onChain = looksLikeMint(symbol);
  const majors = useMajors();
  const token = useTokenInfo(onChain ? symbol : null);

  /*
   * THE SERIES IN WHATEVER UNIT IS SELECTED.
   *
   * Scaled here rather than inside PriceChart because the chart is a renderer:
   * it is handed bars and draws them, and teaching it about supply would make
   * it the second place that knows what a market cap is. Its axis formatter
   * already abbreviates millions and billions — that comment predates this
   * toggle and was written for exactly this case.
   *
   * `useMemo` on the array: PriceChart rebuilds its series whenever `candles`
   * changes identity, so mapping on every render would redraw a thousand bars
   * every time the price ticked.
   */


  const supply = supplyOf(token);
  const mult = factor(denom, supply);

  /* Display identity. For a mint it comes from the token itself; the listed
     Solana markets carry a nicer name, so they win where they exist. */
  const listed = onChain ? marketByMint(symbol) : null;
  /*
   * THE MAJORS' PLAIN NAMES WIN OVER THE MINT'S OWN.
   *
   * BTC and ETH are wrapped assets, and their mints describe the bridge rather
   * than the coin — "WBTC · Wrapped BTC (Portal)", "Ether (Portal)". A trader
   * thinks in Bitcoin and Ethereum, and the long forms were wide enough to push
   * the price and every stat card onto a second row while SOL fit on one.
   * MARKETS holds the plain names, so it is checked first. Every other token
   * falls through to its own name, which chart-header truncates.
   */
  const major = onChain ? MARKETS.find((m) => m.symbol === symbol) : undefined;
  const market: MarketDef = onChain
    ? {
        symbol,
        base: major?.base ?? listed?.symbol ?? token?.symbol ?? "…",
        name: major?.name ?? listed?.name ?? token?.name ?? "",
        /* Supply is a hardcoded table for the Binance majors and has no
           equivalent here. Zero rather than a guess: market cap for an
           on-chain token comes from Jupiter, which reports it directly. */
        supply: 0,
        hue: listed?.hue ?? "#516af6",
        glyph: listed?.glyph ?? (token?.symbol ?? "?").slice(0, 1),
      }
    : marketOf(symbol);

  /*
   * Refetch when the market or the interval changes — but NOT on mount for
   * what the server already fetched.
   *
   * The guard compared against SYMBOL, the Binance pair, and the page now
   * opens on the SOL mint — so it stopped matching and every load refetched
   * candles the server had already sent. Three times, because `initial` was a
   * dependency. Compared against `initialSymbol` it means what it says.
   *
   * `initial` is deliberately NOT a dependency. It is the server's payload for
   * one particular market and interval; re-running this because its identity
   * changed refetches something nobody asked for.
   */
  /*
   * What is already drawn, so the effect can be run twice and do the work
   * once. StrictMode invokes every effect twice in development, which quietly
   * defeats a "have I run before" boolean — the first pass consumes the flag
   * and the second pass does the thing the flag existed to prevent. Keying on
   * the market instead is idempotent: running it ten times fetches nothing new.
   */
  /*
   * Read on the first render only — both uses below are initialisers.
   *
   * THE TWO ARE NOT THE SAME QUESTION, and conflating them cost a flash of
   * "Loading" over a perfectly drawable chart. "Is this payload old?" decides
   * whether to refetch THIS SECOND; "which market do these bars belong to?"
   * decides whether they may be shown at all. The server's payload is always
   * for the market the page opened on, however many minutes old it is.
   */
  const loaded = useRef(
    current(initial, initialInterval) ? `${initialSymbol}|${initialInterval}` : "",
  );

  /*
   * WHICH MARKET THE BARS IN `candles` CAME FROM — in state, because both the
   * chart and the live price have to see it during render.
   *
   * `loaded` is a ref: right for an idempotence check, useless for deciding
   * what to draw, because writing it re-renders nothing. So it is kept twice.
   */
  const [drawnKey, setDrawnKey] = useState(`${initialSymbol}|${initialInterval}`);

  /*
   * THE CHART IS HOLDING SOMEBODY ELSE'S SERIES.
   *
   * `pending` is useTransition's, and it ends when React finishes the render
   * — long before the candles land — so fading on it flickered back to full
   * strength while the old coin was still drawn. This is the exact condition:
   * the bars in hand belong to a market that is no longer open.
   */
  const otherMarket = drawnKey !== `${symbol}|${interval}`;

  /*
   * OLDER BARS, FETCHED AS THE CHART IS DRAGGED LEFT, back to the token's
   * first trade.
   *
   * Kept apart from `candles` on purpose. `candles` is the newest 300 bars and
   * the twenty-second poll replaces it whole; history folded into it would be
   * thrown away on the next poll. Here it is only ever prepended to, and it is
   * tagged with the market it belongs to, so switching token or interval
   * starts from nothing instead of grafting one coin's past onto another.
   *
   * Where the two overlap the poll's bars win: they are the newer read of the
   * same bars. `done` means a page came back empty, which is the launch.
   */
  const [older, setOlder] = useState<{ key: string; bars: Candle[]; done: boolean }>({ key: "", bars: [], done: false });
  const olderRef = useRef(older);
  const drawnKeyRef = useRef(drawnKey);
  useEffect(() => {
    olderRef.current = older;
    drawnKeyRef.current = drawnKey;
  }, [older, drawnKey]);
  const olderBusy = useRef(0);

  const loadOlder = useCallback((oldest: number) => {
    const key = drawnKeyRef.current;
    const have = olderRef.current;
    if (have.key === key && have.done) return;
    /* One page in flight, and no faster than once a second after a failure:
       the chart reports the left edge on every pixel of a drag. */
    if (olderBusy.current > Date.now()) return;
    olderBusy.current = Date.now() + 30_000;
    const [sym, iv] = key.split("|");
    void fetch(`/api/candles?symbol=${sym}&interval=${iv}&before=${Math.floor(oldest)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(({ candles: got }: { candles: Candle[] }) => {
        setOlder((prev) => {
          const base = prev.key === key ? prev : { key, bars: [], done: false };
          if (drawnKeyRef.current !== key || base.done) return base;
          const edge = Math.min(base.bars[0]?.time ?? Infinity, oldest);
          const fresh = (got ?? []).filter((b) => Number.isFinite(b?.time) && b.time < edge);
          if (fresh.length === 0) return { ...base, done: true };
          return { key, bars: [...fresh, ...base.bars], done: false };
        });
        olderBusy.current = 0;
      })
      .catch(() => {
        olderBusy.current = Date.now() + 1_000;
      });
  }, []);

  const withHistory = useMemo(() => {
    if (older.key !== drawnKey || older.bars.length === 0) return candles;
    const first = candles[0]?.time ?? Infinity;
    return [...older.bars.filter((b) => b.time < first), ...candles];
  }, [older, drawnKey, candles]);
  const shownCandles = useMemo(() => scaleCandles(withHistory, mult), [withHistory, mult]);

  useEffect(() => {
    const key = `${symbol}|${interval}`;
    let alive = true;
    let attempt = 0;
    let timer = 0;

    /* The next ask. Chained off each completed load rather than set on an
       interval, so a slow response delays the following request instead of
       stacking a second one behind it. */
    const again = () => {
      if (!alive) return;
      timer = window.setTimeout(() => void load(), SERIES_EVERY_MS);
    };

    const load = async () => {
      try {
        const res = await fetch(`/api/candles?symbol=${symbol}&interval=${interval}`);
        if (!alive) return;
        if (!res.ok) throw new Error(String(res.status));
        const { candles: next } = (await res.json()) as { candles: Candle[] };
        if (!alive) return;

        /*
         * NEVER REPLACE A CHART WITH NOTHING.
         *
         * An empty series means "we could not see", not "this token has no
         * history" — and blanking a drawn chart to say so throws away the only
         * information on screen. A stale chart is readable; an empty one is
         * indistinguishable from a broken app, which is what it looked like.
         *
         * A token that genuinely has no candles starts empty and stays empty,
         * which is correct: there was never anything to lose.
         */
        if (next.length === 0) {
          setCandles((prev) => (prev.length > 0 ? prev : next));
          if (!retry()) again();
          return;
        }
        setCandles(next);
        loaded.current = key;
        setDrawnKey(key);
        attempt = 0;
        again();
      } catch {
        /* Keep whatever is drawn and try again. The upstreams here fail
           transiently — a 429 from GeckoTerminal's free tier, a DNS blip —
           and both are gone by the next attempt. Once the three quick goes
           are spent the slow poll takes over, so a chart that failed to load
           still repairs itself without a refresh. */
        if (!retry()) again();
      }
    };

    /** Up to three goes, backing off. Returns false once they are spent. */
    function retry(): boolean {
      if (!alive || attempt >= 3) return false;
      const wait = [600, 1800, 4000][attempt];
      attempt += 1;
      window.setTimeout(() => {
        if (alive) void load();
      }, wait);
      return true;
    }

    /*
     * ALREADY ON SCREEN, AND STILL CURRENT — so nothing is fetched now. The
     * poll above still runs: what the server drew is right for this second
     * and wrong for the next minute.
     *
     * IT SITS HERE, NOT AT THE TOP OF THE EFFECT, and that is not tidiness.
     * `load` is a const, so returning before its declaration leaves it in the
     * temporal dead zone for the life of the closure — the timer then fired
     * twenty seconds later into "Cannot access 'load' before initialization",
     * once, silently, and the chart went back to never refetching. Every path
     * out of this effect has to pass the declarations it scheduled.
     */
    if (loaded.current === key) {
      again();
      return () => {
        alive = false;
        window.clearTimeout(timer);
      };
    }

    startTransition(() => {
      void load();
    });

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // `initial` is intentionally absent — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval, initialSymbol, initialInterval]);

  /*
   * Drop the live price the moment the market changes.
   *
   * Without this, BTC's $78,000 stays in `live` until the first SOL tick
   * arrives — and `live` is what the ticket prices a buy at. For a few hundred
   * milliseconds after every row click, the buy button would size a position
   * off the previous market's price.
   */
  useEffect(() => setLive(undefined), [symbol]);

  /*
   * Live bars pushed over a websocket — BINANCE ONLY.
   *
   * There is no equivalent for a Solana token without an RPC provider's pool
   * subscription, so an on-chain market's price arrives from the /api/prices
   * poll instead: seconds rather than a tick. That is the honest ceiling, and
   * it is the one place Helius would actually buy something.
   *
   * Subscribing with a mint would open a socket to a Binance stream that does
   * not exist and reconnect against it forever.
   */
  useEffect(() => {
    if (onChain) return;
    return subscribeCandles(interval, (c) => setLive(c.close), symbol);
  }, [interval, symbol, onChain]);

  /*
   * An on-chain market's live price, FROM THE SHARED FEED.
   *
   * This used to run its own five-second poll. It got the right number and
   * the market list got a different right number, because the list carried
   * whatever price arrived with the token feed — so SOL read $100.77 in the
   * header and $100.74 in the row beside it. Both components read one object
   * now, so they move together or not at all.
   */
  const openMarks = useSolPrices("open-market", onChain ? [symbol] : []);
  const openMark = onChain ? (openMarks[symbol] ?? null) : null;

  useEffect(() => {
    if (openMark) setLive(openMark.usd);
  }, [openMark]);

  /*
   * The drag itself, on the WINDOW rather than the handle.
   *
   * A pointer moving faster than React re-renders leaves the handle behind,
   * and a handler bound to the handle stops receiving events the moment the
   * cursor is outside it — the panel then sticks mid-drag. Listening on the
   * window for as long as the drag lasts is what makes it track properly.
   */
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragging.current || !bodyRef.current) return;
      const bottom = bodyRef.current.getBoundingClientRect().bottom;
      // Floors and ceilings, or the chart can be dragged out of existence and
      // the divider becomes unreachable.
      setLowerH(Math.max(64, Math.min(bottom - e.clientY, 460)));
    };
    const onUp = () => {
      dragging.current = false;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const startDrag = useCallback(() => {
    dragging.current = true;
    // Without these the drag selects the table text under the cursor and the
    // cursor flickers back to the arrow whenever it leaves the handle.
    document.body.style.userSelect = "none";
    document.body.style.cursor = "row-resize";
  }, []);

  /* Book depth for the Liquidity reading. Polled slowly — it is a context
     number, not something anyone trades off tick by tick. */
  useEffect(() => {
    let alive = true;
    /*
     * AN AMM HAS NO ORDER BOOK, so there is nothing to ask for here on a
     * Solana market. The equivalent question is price impact at size, which
     * /api/quote already answers — a different reading rather than the same
     * one from another source, and a change to make deliberately rather than
     * by quietly substituting a number that means something else.
     */
    if (onChain) {
      setDepth(null);
      return;
    }
    const load = async () => {
      try {
        const res = await fetch(`/api/depth?symbol=${symbol}`);
        if (!res.ok) return;
        const { depthUsd } = (await res.json()) as { depthUsd: number };
        if (alive) setDepth(depthUsd);
      } catch {
        /* Keep the last reading rather than blanking the box. */
      }
    };
    setDepth(null);
    void load();
    const id = window.setInterval(load, 20_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [symbol]);

  const last = live ?? candles[candles.length - 1]?.close;

  /*
   * Prices for every market, for rules on markets nobody is looking at.
   *
   * The websocket only carries the open market. A stop armed on BTC while the
   * user watches SOL would otherwise never be checked — so the poll that fills
   * the left panel doubles as the feed for everything else. Coarser, and
   * honest about it; the server worker is what makes it uniform.
   *
   * Memoised because it is a dependency of the engine's tick, and a fresh
   * object every render would re-run the tick on every render.
   */
  const prices = useMemo(
    () => Object.fromEntries(majors.map((m) => [m.id, m.priceUsd])),
    [majors],
  );

  /*
   * THE POSITION IS SOL, WHATEVER MARKET IS OPEN.
   *
   * The account panel and the header bag were marked at `last` — the price of
   * whatever chart you happen to be looking at. Open BTC while holding SOL and
   * the same four SOL were valued at $77,000 each: the bag read $312,708 and
   * open P&L read +75,295%. Nothing was wrong with the ledger; the number
   * shown against it was simply another market's price.
   *
   * A screen that tells someone they are up seventy-five thousand percent is
   * the worst kind of false — it is specific, confident, and in the direction
   * people want to believe. Marking uses SOL's own price, from the poll,
   * falling back to the live tick only when SOL is the open market.
   *
   * cipher: the paper ledger holds one asset. When it holds many, this becomes
   * a price-by-mint lookup and the fallback disappears.
   */
  /*
   * THE ENGINE KEYS ON MINTS, the chart keys on Binance pairs.
   *
   * Translated here, at the single point where a market key crosses into the
   * trigger engine, rather than anywhere downstream — a rule written with
   * "SOLUSDT" in its market column is a rule the worker asks Jupiter about by
   * that name, gets no price for, and skips forever.
   *
   * A market with no Solana listing keeps its pair and stays chart-only. That
   * is honest rather than lazy: the ledger holds one asset today, so BTC is
   * something to look at and not something to hold, and a mint invented for it
   * would be a promise nothing can keep.
   */
  const triggerMarket = useMemo(() => mintFor(symbol) ?? symbol, [symbol]);
  const triggerPrices = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [pair, price] of Object.entries(prices)) out[mintFor(pair) ?? pair] = price;
    return out;
  }, [prices]);

  /* Cap for the open market, from the same supply table the list uses — so
     the header and the row a click arrived from cannot disagree. */
  /*
   * Cap comes from the supply table for a Binance pair and from Jupiter for a
   * mint. Never price × 0, which is what the table would give for a token it
   * has never heard of — a market cap of exactly zero printed with confidence.
   */
  const marketCap = onChain
    ? (token ? displayCap(token) : null)
    : last
      ? last * market.supply
      : null;

  /*
   * A real 24-hour change, found by walking back to the bar closest to 24h
   * ago rather than using candles[0].
   *
   * The first loaded bar is not "24h ago" on any interval: 1000 hourly
   * candles is six weeks. Measuring from it and labelling the result "1H"
   * printed +39.92% on a day SOL had barely moved — a number that looks
   * authoritative and is simply false.
   *
   * Returns null when the loaded window is shorter than a day (1m bars cover
   * about 16 hours), because "we cannot see that far back" is a different
   * statement from "it did not move".
   */
  const DAY = 86_400;
  const cutoff = candles.length ? candles[candles.length - 1].time - DAY : 0;
  const dayAgo = candles.find((c) => c.time >= cutoff);
  const spansDay = Boolean(dayAgo && candles[0].time <= cutoff);
  /*
   * ON-CHAIN: the change that came with the price. Anything else is a THIRD
   * number for the same coin — the header derived it by walking the candle
   * series back 24h while the row showed Jupiter's own figure, so SOL was down
   * 1.65% in one place and 1.28% in the other. Same response, same moment,
   * same number.
   *
   * For a Binance pair the candle walk stays: it is the only source there, and
   * it is honest about refusing when the loaded window is shorter than a day.
   */
  const change = onChain
    ? (openMark?.change24h ?? null)
    : spansDay && dayAgo && last
      ? ((last - dayAgo.open) / dayAgo.open) * 100
      : null;

  /*
   * Traded volume over the same 24h. THE UNIT DEPENDS ON THE SOURCE.
   *
   * Binance klines report volume in BASE UNITS — SOL, not dollars — so they
   * have to be multiplied by the price, and skipping that printed a 69-cent
   * market. GeckoTerminal reports volume ALREADY IN DOLLARS, and multiplying
   * that by the price again inflates it by the price of the coin.
   *
   * Which it did: cipher showed $2.14B of SOL volume in a single pool while
   * the entire aggregated market did $249M. A pool cannot out-trade every
   * venue combined by ninefold, which is what made it obvious. The honest
   * figure for that pool was $21.7M.
   */
  /*
   * ON-CHAIN VOLUME COMES FROM THE TOKEN, NOT FROM THE CHART WINDOW.
   *
   * Summing the visible candles made a property of the market depend on which
   * interval you were looking at. Three hundred bars is twelve days at 1h and
   * five HOURS at 1m, so `spansDay` was false on the short intervals and the
   * stat rendered as "—": the same coin showed $12.38M of volume on one tab
   * and nothing at all on the next. A number that disappears when you zoom in
   * is worse than one that is slightly stale, because it reads as a dead feed.
   *
   * Jupiter reports the real figure directly, over a true rolling 24 hours,
   * across every pool — which is the right scope for cipher specifically,
   * since routing spends the whole market rather than one venue. It is why
   * this reads roughly double fomo's, whose volume and liquidity are both a
   * single pool's. Buys and sells are summed rather than double-counted: on
   * PUMP the two sides carry 178,229 and 170,558 trades at $95.6 and $102.8
   * average, which are disjoint sets of swaps, not one set counted twice.
   *
   * IT WILL LOOK ENORMOUS ON SOL, and that is not a bug. Nearly every memecoin
   * on Solana is quoted against SOL, so SOL's traded volume includes its work
   * as the pair currency in everything else — about $6.9B against a few
   * hundred million of SOL/USD. The figure answers "how much of this token
   * changed hands", which is the question worth asking for the tokens cipher
   * exists to trade, and an odd one only for the handful that are themselves
   * the denominator.
   */
  const dayVolumeUsd = onChain
    ? (token?.volume24hUsd ?? null)
    : spansDay
      ? candles
          .filter((c) => c.time >= cutoff)
          .reduce((sum, c) => sum + c.volume * c.close, 0)
      : null;

  /* Shared by the desktop and phone layouts: one chart, one Sana. */
  const chartPanel = (
        <section className="relative flex flex-col overflow-hidden rounded-2xl border border-line bg-panel">
          <ChartHeader
            market={market}
            icon={token?.icon ?? null}
            price={last}
            marketCap={marketCap}
            change={change}
            volumeUsd={dayVolumeUsd}
            /*
             * An AMM has no order book, so `depth` is null on a Solana market
             * — but "how much is in the pool" is a real and better answer to
             * the same question, and Jupiter has been returning it in the
             * price response all along while the header printed a dash.
             */
            depthUsd={onChain ? (openMark?.liquidityUsd ?? null) : depth}
            interval={interval}
            onInterval={setInterval}
            pending={pending}
            denom={denom}
            onDenom={setDenom}
            canMcap={supply !== null}
            /* Only when there is something to reopen: the chevron IS the
               panel's absence, so it must not sit there while it is open. */
            onExpand={panelOpen ? undefined : () => setPanelOpen(true)}
            zone={zone}
            onZone={setZone}
          />

          {/*
            * A real height again. The column no longer fills the viewport —
            * it is content inside a scrolling region — so there is nothing for
            * flex-1 to take a share of.
            *
            * data-wheel-lock: the chart owns the wheel over itself. Without it
            * a zoom also scrolled the region, so the candles came closer and
            * the whole column slid at the same time. See Scroller.
            */}
          {/*
            * A CROSSFADE, NOT A SNAP.
            *
            * Switching coins reads as a blip because three things land on
            * different frames: the header swaps instantly, the old candles sit
            * frozen while the fetch is in flight, then setData plus resetView
            * replaces a thousand bars in one paint. Nothing is broken and it
            * still feels broken.
            *
            * Dimming while the fetch is pending turns that into one motion:
            * the old series recedes, the new one arrives at full strength.
            * 180ms out and 260ms back — leaving is quicker than arriving, so
            * the chart never looks like it is hesitating.
            *
            * Opacity only. Moving or scaling the canvas would make the bars
            * themselves appear to shift, which is the one thing a price chart
            * must never do.
            */}
          <div
            data-wheel-lock
            className={`h-[46dvh] min-h-[260px] lg:h-[55vh] lg:min-h-[320px] transition-opacity ${
              otherMarket ? "opacity-[0.45] duration-150" : "opacity-100 duration-300"
            } ease-out`}
          >
            <PriceChart
              resetSignal={chartReset}
              /*
                * NEVER ANOTHER TOKEN'S BARS. This was the opposite rule, and
                * the reasoning behind it was sound and the result was not: an
                * empty chart looks broken, so the previous coin's series was
                * held and faded until the new one landed.
                *
                * What it actually produced was USDC's header, USDC's legend
                * reading O/H/L/C 0.99974, and SOL's candles underneath on a
                * price axis reading 100 to 110 — with the right-hand scale
                * still quoting the last token's dollars for one at $0.0005.
                * A faded chart is not read as "loading", it is read as the
                * price of the thing named above it. Being briefly blank is a
                * smaller lie than being briefly wrong.
                */
              candles={otherMarket ? [] : shownCandles}
              pending={otherMarket}
              /*
                * THE KEY NAMES THE MARKET THE BARS CAME FROM, not the row
                * that is highlighted.
                *
                * Those differ for the second between a click and its
                * response, and this is where the two screenshots came from.
                * The key changed on the click, so the chart decided it was
                * looking at a new series and ran setData — with the OLD
                * candles, the only ones in hand — and then recorded USDC's
                * key as the identity of SOL's bars. When USDC's series did
                * arrive the key matched, so it took the update() path and
                * appended USDC's $1 bars to SOL's $108 history. One series,
                * two assets, autoscaled from -60 to 140, which is the flat
                * line in the screenshot.
                *
                * Keyed on the data's own market, the two can never disagree.
                */
              seriesKey={`${drawnKey}|${denom}`}
              onNeedOlder={otherMarket ? undefined : loadOlder}
              /*
                * NO LIVE PRICE INTO A SERIES THAT IS NOT THIS MARKET'S.
                *
                * Redundant now that foreign bars are never drawn, and kept
                * because it is the second lock on the same door: the chart
                * once folded one token's price into another's history and
                * drew a single bar from $0.00253 to $0.02122 — PAID opening
                * at +738% on wifout's history, every time you clicked a coin.
                */
              livePrice={otherMarket || live === undefined ? undefined : live * mult}
              barSeconds={intervalSeconds(interval)}
              /* The token's NAME, not its ticker — "Solana" reads as a market
                 and "SOL" reads as the thing beside it in the header. */
              name={market.name || market.base}
              interval={interval}
              zone={zone}
            />
          </div>

          {/*
            * THE MARK OVERLAYS. It takes no layout space at all.
            *
            * It used to be a centred row of its own, so folding the bar
            * swapped a 90px block for a 60px one rather than removing it — a
            * gap where the bar had been, with a dot floating in it. Absolute,
            * so the chart and the table close right up and the mark sits on
            * whatever happens to be underneath.
            *
            * At the bottom edge of the chart because that is exactly where the
            * bar collapses from: clicking it expands in place rather than
            * making the page jump to somewhere the mark was not.
            *
            * pointer-events-none on the layer, or the full-width strip either
            * side of the mark would steal clicks from the candles behind it.
            * Auto back on for the mark itself.
            */}
          {/*
            * ALWAYS RENDERED, scaled to nothing when the bar is open.
            *
            * Mounting it on fold would pop it in at full size with no way to
            * animate the arrival — an element cannot transition from not
            * existing. It is absolute either way, so keeping it costs no
            * layout.
            *
            * Delays mirror the bar's: appearing waits for the bar to be mostly
            * gone, disappearing goes first.
            */}
          <div
            aria-hidden={!sanaFolded}
            className={`pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center transition-all duration-300 ease-out ${
              sanaFolded
                ? "scale-100 opacity-100 delay-[120ms]"
                : "scale-50 opacity-0"
            }`}
          >
            <div className={sanaFolded ? "pointer-events-auto" : ""}>
              <SanaMark onOpen={() => setSanaFolded(false)} />
            </div>
          </div>
        </section>
  );

  const sanaBar = (collapse?: () => void) => (
            <Sana
              price={last}
              market={market.base}
              symbol={symbol}
              interval={interval}
              majors={majors}
              /* The terminal owns the market, the interval and the layout, so
                 Sana asks rather than sets — a component cannot change its
                 parent's state, and "show me BTC on the daily" has to work. */
              onNavigate={(to) => {
                if (to.symbol) setSymbol(to.symbol);
                if (to.interval) setInterval(to.interval);
                if (to.panel) setPanelOpen(true);
              }}
              onUi={(action) => {
                if (action === "collapsePanel") setPanelOpen(false);
                else if (action === "expandPanel") setPanelOpen(true);
                else if (action === "splitBottom") setSplit("bottom");
                else if (action === "splitRight") setSplit("right");
                else if (action === "resetChart") setChartReset((n) => n + 1);
              }}
              depthUsd={depth}
              onCollapse={collapse}
            />
  );

  const tokenTabs = (
    <TokenTabs token={token} symbol={market.base} mint={onChain ? symbol : null} />
  );

  return (
    /*
     * The engine sits inside the account and outside the UI.
     *
     * Inside, because a fired rule has to move the same balance the ticket
     * moves. Outside the layout, because the alerts panel, the ticket and
     * Sana all read armed rules, and a provider below any of them would mean
     * lifting state back up the first time a second one needed it.
     */
    <TriggerProvider live={live ?? null} market={triggerMarket} prices={triggerPrices}>
    {/*
     * EXACTLY THREE SCROLLBARS, one per column, and none at the browser edge.
     *
     * The shell is the viewport again. A document that grows past the screen
     * gets a fourth bar at the browser's own edge, which is the one thing this
     * layout must not have — the header and the ticker are meant to be fixed
     * points, and the three columns are meant to move independently.
     */}
    <div
      className="terminal-shell relative flex h-dvh flex-col gap-1.5 overflow-hidden bg-ink p-1.5 lg:gap-2 lg:p-2"
      /* An iPhone opened from the Home Screen draws under the notch and the
         home bar; these keep the header and the tab bar clear of both. */
      style={{ paddingTop: "max(env(safe-area-inset-top), 6px)", paddingLeft: "max(env(safe-area-inset-left), 6px)", paddingRight: "max(env(safe-area-inset-right), 6px)" }}
    >
      {/* ---------------- header ---------------- */}
      {/*
        * Sticky, and wrapped.
        *
        * The wrapper is what sticks, not the bar — and it carries the page's
        * own background and padding, bled out past the shell with -mx-2/-mt-2.
        * Sticking the bar itself at top-2 left an eight-pixel sliver of the
        * shell's padding above it, and the content scrolled up THROUGH that
        * gap: a moving stripe of candles above a header that was supposed to
        * be covering them.
        */}
      {/*
        * THREE COLUMNS, 1fr / auto / 1fr, so the search sits on the page's
        * centre line rather than in the gap between the logo and the balance.
        *
        * It was a flex row with the search on mx-auto, which centres it in the
        * LEFTOVER space — and the right cluster is several times wider than the
        * logo, so the "centred" search sat visibly left of middle. Equal outer
        * columns put the middle one on the true centre whatever either side
        * holds.
        */}
      {/* z-30: with a wallpaper on, the frosted blur makes the header its own
          stacking layer, and the settings and account menus that drop out of
          it were painted UNDER the columns below. */}
      <header className="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-panel px-3 py-2 lg:grid lg:grid-cols-[1fr_minmax(0,28rem)_1fr] lg:gap-3">
        <div className="flex items-center gap-3">
          <a href="/" className="shrink-0 font-display text-xl lowercase text-champagne">
            cipher
          </a>
          <span className="shrink-0 rotate-[-6deg] rounded bg-accent px-1.5 py-0.5 font-sans text-[8.5px] font-extrabold uppercase tracking-[0.08em] text-ink">
            beta
          </span>
        </div>

        {/* On a platform with more markets than fit a list, search is the
            primary navigation — so it takes the centre. */}
        {/* Its own full-width row on a phone, under the logo and buttons. */}
        <div className="order-last w-full lg:order-none lg:w-auto">
          <MarketSearch onSelect={setSymbol} />
        </div>

        <div className="flex items-center justify-end gap-2 lg:gap-3">
          <span className="shrink-0 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 font-sans text-[9px] font-extrabold uppercase tracking-[0.1em] text-accent">
            Paper<span className="hidden sm:inline"> money</span>
          </span>

          <Cash />

          <SettingsMenu />

          {/* What fired while the tab was closed: real stops, filled limits. */}
          <NotificationBell />

          {/* Was a hardcoded "AR" — a placeholder indistinguishable from a
              working account menu, which is the worst kind. */}
          <AccountMenu />
        </div>
      </header>

      {/* ---------------- body ---------------- */}
      {phone ? (
        <PhoneShell
          chart={chartPanel}
          details={tokenTabs}
          sana={sanaBar()}
          trade={
            <>
              <Ticket price={last} symbol={symbol} market={market.base} depthUsd={depth} />
              {onChain && <AboutToken token={token} symbol={market.base} />}
            </>
          }
          positions={<Positions />}
          markets={(picked) => (
            <SidePanel
              majors={majors}
              symbol={symbol}
              onSelect={(s) => {
                setSymbol(s);
                picked();
              }}
              split={split}
            />
          )}
        />
      ) : (
      <div
        ref={bodyRef}
        /* `relative`, so the reopen chevron below anchors to THIS grid rather
           than to the viewport. Absolute with no positioned ancestor put it
           over the app header, on top of the wordmark. */
        className="relative grid min-h-0 flex-1 gap-2"
        // Grid template in a style rather than a class: the left column has to
        // collapse to zero when the panel is closed, and Tailwind cannot hold
        // a conditional arbitrary value without generating both classes.
        /*
         * PERCENTAGES, not pixels, and they are fomo's own proportions.
         *
         * Measured off their page at 1920: the market list is ~496px and the
         * ticket column ~464px, so 26% and 24%. cipher was 248px and 320px —
         * 16% and 21% — which is why the left panel felt cramped beside
         * theirs even though the rows were the same height.
         *
         * Kept as percentages because fomo's absolute widths are designed for
         * 1920 and would leave under 600px of chart on a 1536 laptop. These
         * land on their exact pixel widths at 1920 and stay proportional below
         * it.
         */
        /*
         * TWO columns now, not three: the market list, and everything else.
         *
         * Everything else scrolls as ONE region under a single bar on the far
         * right — chart, prompt bar, fills, ticket and flow all move together.
         * The market list does not, because it is how you navigate: scrolling
         * it away to read a ticket is losing the thing you steer with.
         */
        /* 22.1% is 26% less fifteen percent, on the user's instruction. A
           percentage rather than a pixel width so the split holds on a
           laptop and on a 4K monitor. */
        style={{ gridTemplateColumns: panelOpen ? "22.1% minmax(0,1fr)" : "minmax(0,1fr)" }}
      >
        {panelOpen && (
          <div className="hidden min-h-0 lg:flex lg:flex-col">
            <SidePanel
              majors={majors}
              symbol={symbol}
              onSelect={setSymbol}
              split={split}
              onSplit={setSplit}
              onCollapse={() => setPanelOpen(false)}
            />
          </div>
        )}

        {/*
          * THE SCROLLING REGION. One bar, far right, 144px.
          *
          * Its children are a grid rather than a flex row so the chart and the
          * ticket keep their proportions while the whole thing moves. 32% of
          * this region is 24% of the viewport, which is the width the ticket
          * column had when it was a top-level grid column.
          */}
        <Scroller className="min-h-0" barHeight={144}>
          {/*
            * A RUNWAY OF TWO SCREENS, deliberately empty below the cards.
            *
            * The region was 761px of content in a 614px window, so it moved
            * about a hundred and fifty pixels and stopped — the right column
            * barely shifted before hitting the end, which reads as a scroll
            * that is broken rather than one that is short.
            *
            * `min-h-[200dvh]` makes the row two viewports tall whatever is in
            * it, so both columns travel the full way up and out and the space
            * underneath them is space rather than a wall. It is on the ROW so
            * the two columns share one runway and cannot drift apart; putting
            * it on either column alone would make that column the taller
            * sibling and reintroduce the stretch that `self-start` exists to
            * stop.
            *
            * `dvh` rather than `vh`: on mobile the URL bar collapses on scroll
            * and `vh` keeps measuring the tall viewport, which leaves a gap
            * that grows as you scroll.
            *
            * cipher: the emptiness is the point today and should not stay the
            * point. fomo's equivalent run is filled with the holders table.
            * This is where a holders or recent-trades panel goes.
            */}
          <div
            className="grid min-h-[200dvh] gap-2 pr-2.5"
            style={{ gridTemplateColumns: "minmax(0,1fr) 32%" }}
          >

        {/*
          * The chart column, with Sana beneath it.
          *
          * Sana used to float over the whole shell, which meant it had no
          * column to belong to: it was centred on the PAGE, so it sat off
          * centre against the chart, and the fills table had to carry a 104px
          * margin to stay out from under it.
          *
          * Inside the column it is simply the last row — bounded by the same
          * width as the chart, and nothing is underneath anything.
          */}
        {/*
          * The chart column does NOT scroll. Two bars, not three.
          *
          * Which means everything in it has to FIT, and the chart is what
          * absorbs the difference: the prompt bar and the fills table keep
          * their heights and the chart takes whatever is left. That is the
          * right way round anyway — the table is a fixed number of rows and
          * the prompt bar is one line, while a chart stays legible at any
          * height above a floor.
          */}
        <div className="relative flex flex-col gap-2">
        {chartPanel}

        {/*
          * SANA SITS BETWEEN THE CHART AND THE TABLE.
          *
          * It was the last thing in the column, under the fills — which put the
          * primary input of the product below a table you scroll past to reach
          * it. On fomo the equivalent row sits immediately under the chart.
          *
          * It is also simply where the eye already is: you read the chart, you
          * form an intent, and the place to say it is the next thing down.
          */}
        {/*
          * grid-rows 1fr -> 0fr, NOT max-height.
          *
          * A max-height transition animates a number the content never
          * reaches: going 70vh to 0, nothing visibly moves until the value
          * drops below the bar's real height, so the first two thirds of the
          * animation are dead time and the rest is a snap. Rows in fr units
          * animate the CONTENT's own height, so the whole 300ms is motion.
          *
          * Opening waits 120ms for the mark to get out of the way; closing
          * starts immediately so the bar is already shrinking as the mark
          * arrives. Without the stagger the two cross in the middle and there
          * is a frame with both of them at half strength.
          */}
        <div
          className={`grid shrink-0 transition-all duration-300 ease-out ${
            sanaFolded
              ? "-mb-2 grid-rows-[0fr] opacity-0"
              : "grid-rows-[1fr] opacity-100 delay-[120ms]"
          }`}
          aria-hidden={sanaFolded}
        >
          <div className="overflow-hidden">
            {sanaBar(() => setSanaFolded(true))}
          </div>
        </div>

        {/* "Split right" gives the chart the whole column. */}
        {split === "bottom" && (
          <section className="flex shrink-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
            {/*
              * The divider.
              *
              * touch-none because a pointerdown on a scrollable panel is a
              * scroll gesture on touch devices — without it the browser claims
              * the pointer and the drag never starts.
              */}
            <div
              onPointerDown={startDrag}
              onDoubleClick={() => setLowerH(232)}
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize the holders and swaps panel"
              title="Drag to resize · double-click to reset"
              className="group flex h-2 shrink-0 cursor-row-resize touch-none items-center justify-center transition-colors hover:bg-raised"
            >
              <span className="h-[3px] w-8 rounded-full bg-line transition-colors group-hover:bg-ash" />
            </div>
            <div style={{ height: lowerH }} className="shrink-0 overflow-hidden">
              {/* `symbol` IS the mint whenever a real token is open — that is
                  what looksLikeMint() above decides — so a Binance major
                  passes null and the tabs say there is nothing behind the
                  chart rather than showing an empty table. */}
              {tokenTabs}
            </div>
          </section>
        )}
        </div>

        {/*
          * ONE SCROLLER FOR THE WHOLE COLUMN, with its bar at the far right.
          *
          * The ticket used to scroll inside itself while a second panel sat
          * pinned below it — two independent scroll regions stacked, and the
          * bar appeared in
          * the middle of the page against the ticket's inner edge rather than
          * at the edge of the screen. fomo scrolls the entire right column as
          * one: ticket, then panels, then positions, one bar at the rightmost
          * end.
          *
          * This is the exact inverse of the arrangement that broke before, so
          * it only works if the CHILDREN stop being flexible. Ticket is now
          * shrink-0 at its natural height; if it ever goes back to flex-1 with
          * its own overflow, flexbox will compress it and its internal
          * overflow will clip the account panel mid-row again.
          */}
        {/* No scroller of its own any more — it moves with the region. */}
        {/*
          * NOT STRETCHED, AND NOT PINNED EITHER.
          *
          * `self-start` is doing the work. Without it the aside inherits the
          * CHART COLUMN's height through `align-items: stretch` — 761px of
          * chart, Sana and fills — and reads as needing a scroll when its own
          * content is 609px and fits the 614px region with room to spare. The
          * empty 150px underneath was the whole of the problem.
          *
          * It was briefly `sticky top-0` as well, which held it still while
          * the chart column scrolled past. That is not how fomo behaves:
          * scrolling there moves the right column with the page until it runs
          * out and leaves space, while the market list on the far left — its
          * own scroll region, a sibling of this one — does not move at all.
          * cipher already had the second half right; this is the first.
          */}
        <aside className="flex flex-col gap-2 self-start [&>*]:shrink-0">
          <Ticket price={last} symbol={symbol} market={market.base} depthUsd={depth} />
          {/*
            * Under the ticket, where fomo puts it: what the coin IS and who has
            * been trading it, read after deciding to look and before deciding
            * to buy. Only for a real mint — a Binance major has a chart and no
            * token behind it, so there is nothing to be about.
            */}
          {onChain && <AboutToken token={token} symbol={market.base} />}
          {/*
            * LAST IN THE COLUMN, below About and its links.
            *
            * The two cards above are both about the coin on screen — what it
            * is, then where to go and read about it. This one is about YOUR
            * money, and it is the only thing here that survives navigating to
            * a different market, so it reads as the floor of the column
            * rather than as another fact about the token.
            *
            * Unconditional, unlike About: holdings do not belong to the open
            * market. Navigating from a coin you hold to one you do not must
            * not make the position disappear, and a Binance major having no
            * mint behind it says nothing about what is in the account.
            */}
          <Positions />
        </aside>
          </div>
        </Scroller>
      </div>
      )}

      {/* Sticky to the bottom for the same reason the header is sticky to the
          top: it is the only thing on the page saying what the rest of the
          market is doing. */}
      {!phone && <StatusBar majors={majors} onSelect={setSymbol} />}
    </div>
    </TriggerProvider>
  );
}

/**
 * The balance in the header. CASH AND TOTAL, never total alone.
 *
 * Total account value is the number a trader glances at, but it is the wrong
 * number to show by itself the moment after a buy: dollars turn into SOL, so
 * a $250 purchase moves it by the fee and nothing else. Shipped that way it
 * read as "the buy did not register", and the honest response to that is to
 * press buy again — which is exactly what happened, six times, for $1,507.
 *
 * Cash is the number that answers "did that come out of my account". It goes
 * first, and it moves by the full amount.
 *
 * Both render "—" until the account is read out of storage. The server always
 * renders the opening deposit, and flashing a balance before correcting to the
 * real figure is, for one frame, the screen telling someone they have money
 * they do not have. That mattered more when the opening deposit was $10,000;
 * it is zero now, so the flash is harmless — but the guard stays, because the
 * bug it prevents comes back the moment anyone funds an account.
 */
/**
 * CASH AND RESET, and nothing else.
 *
 * This showed three figures — cash, the value of what is held, and a total
 * with a percentage return. The holdings value and the total are gone on
 * instruction: the Positions card below already prices every coin, its P&L
 * and its entry, so the header was restating it less precisely. What stays is
 * the one number that answers "can I afford this order".
 */
function Cash() {
  const { account, hydrated, reset } = usePaperAccount();
  const { clearAll } = useTriggers();
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right sm:block">
        <div className="font-sans text-[9.5px] font-bold uppercase tracking-[0.11em] text-ash">
          Cash
        </div>
        <div className="font-mono text-[13px] font-bold tabular-nums">
          {hydrated ? money(account.usdc) : "—"}
        </div>
      </div>

      {/* Two taps to wipe the account. One tap would be a $10,000 reset next to
          a live P&L, which people would hit by accident exactly once. */}
      <button
        onClick={() => {
          if (!confirming) {
            setConfirming(true);
            window.setTimeout(() => setConfirming(false), 4000);
            return;
          }
          reset();
          clearAll();
          setConfirming(false);
        }}
        className={`rounded-lg border px-2 py-1 font-sans text-[9.5px] font-bold uppercase tracking-[0.08em] transition-colors ${
          confirming
            ? "border-down bg-down/15 text-down"
            : "border-line text-ash hover:text-champagne"
        }`}
      >
        {/* `$0k?` is what the old label rendered once the opening balance went
            to zero. The confirmation has to name the number it is wiping TO,
            because that is the whole question being asked. */}
        {confirming
          ? OPENING_DEPOSIT === 0
            ? "Wipe to $0?"
            : `Wipe to $${(OPENING_DEPOSIT / 1000).toLocaleString("en-US")}k?`
          : "Reset"}
      </button>
    </div>
  );
}
