"use client";

import { useState } from "react";
import { mintFor } from "@/lib/chain/markets";
import { usePaperAccount } from "@/lib/account/store";
import { useLiveAccount } from "@/lib/live/use-live-account";
import { runLiveOrder } from "@/lib/live/run";
import { LiveOrders } from "@/components/live/live-orders";
import { LivePositions } from "@/components/live/live-positions";
import { useTriggers } from "@/lib/triggers/store";
import {
  quote,
  fillPrice,
  maxSpendUsd,
  allInPrice,
  positionOf, qtyForBudget, feeForAccount, MAJOR_MINTS } from "@/lib/account/paper";
import { usd, money, compactWords } from "@/lib/format";
import { useTradePreview, COSTLY_PCT } from "./use-trade-preview";
import { DEFAULTS, newId } from "@cipher/shared";
import { parseRows, type Row, type RowKind } from "@/lib/triggers/rows";

/**
 * The trade ticket. Buy, sell, position. Nothing else.
 *
 * Stripped to the shape every serious terminal converges on — side, amount,
 * presets, one button — because everything else that was here was asking the
 * user a question they had not asked to be asked. Gone: the conviction
 * picker (a multiplier on a number you already typed), the squawk box and the
 * share toggle (social, and it belongs with the feed rather than in the path
 * between a decision and a fill).
 *
 * NO FEE IS ITEMISED ANYWHERE, by instruction. The commission is still
 * charged — the ledger would not balance otherwise — so every price on this
 * screen is quoted ALL-IN instead: the figure shown already contains it, and
 * quantity times price equals the cash that actually moves. That is the only
 * way to drop the line item without leaving a balance the user cannot
 * reconcile against the numbers in front of them.
 *
 * Presets are shares — 10%, 25%, 50%, Max — on both sides since 21 Dec 2026
 * (the user's design): of the cash on a buy, of the holding on a sell, where
 * nobody thinks "$500 of my position", they think "half".
 */

type Side = "buy" | "sell";

/**
 * Market or limit.
 *
 * Market is the only one that can execute today: a limit order that is not
 * immediately fillable has to REST, and resting means something watches the
 * price and fires later. That is the trigger engine, and it does not exist
 * yet — the same reason Sana refuses to arm exits.
 *
 * A marketable limit is different and does work: a buy limit at or above the
 * current price, or a sell limit at or below it, can be filled right now. So
 * the tab is not decoration — roughly half the orders people type into it
 * will go through.
 */
type OrderType = "market" | "limit";


/**
 * Slippage presets, in bps.
 *
 * fomo puts this behind a gear beside the amount presets and picks the default
 * for you, which is the right call: most people set it worse than the default
 * would have been, and on a public mempool a wide tolerance is not a safety
 * margin — it is the budget you are offering a sandwich bot.
 *
 * The four are the real decision points. 0.5% is a deep liquid major, 1% is
 * normal, 3% is our default and lands on a moving memecoin, 10% is "I need
 * this fill and I know what it costs".
 */
const SLIPPAGE_PRESETS = [50, 100, 300, 1000];

export function Ticket({
  price,
  symbol,
  market = "SOL",
  depthUsd = null,
}: {
  price: number | undefined;
  /** The market's id — a mint on Solana, a Binance pair for a chart-only major. */
  symbol: string;
  /** The market the chart is showing. See tradable below. */
  market?: string;
  /** Resting book depth, for pricing this order's impact. Null when unknown. */
  depthUsd?: number | null;
}) {
  const { account, hydrated, trade } = usePaperAccount();
  const { armEntry, armExits } = useTriggers();
  /*
   * REAL MONEY for the people the server lists. The buttons then run
   * lib/live/run.ts, the same code as the prompt bar: a swap signed by the
   * wallet, and stops, targets and limits placed with Jupiter. The balances
   * shown are the wallet's, not the paper ledger's.
   */
  const { live, refresh: refreshLive, token: liveToken } = useLiveAccount();
  const real = live.live === true && typeof live.address === "string";
  /* A real order takes seconds of signing; a second press must not place it twice. */
  const [sending, setSending] = useState(false);
  /* Bumped after every real trade so the positions panel re-reads at once. */
  const [traded, setTraded] = useState(0);
  const [side, setSide] = useState<Side>("buy");
  const [orderType, setOrderType] = useState<OrderType>("market");
  /* Defaults come from packages/shared, not from a literal here, so the ticket
     and the prompt compiler can never disagree about what "unstated" means. */
  /* Explicit generics: DEFAULTS is `as const`, so these infer as the literal
     types 300 and true and then refuse every other value. Widen here rather
     than loosening the constant — it being literal is what makes it a
     constant. */
  const [slippageBps, setSlippageBps] = useState<number>(DEFAULTS.slippageBps);
  const [privateSubmission, setPrivateSubmission] = useState<boolean>(
    DEFAULTS.privateSubmission,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [limit, setLimit] = useState("");
  const [amount, setAmount] = useState("");
  /* Optional exits on a buy, market or limit — the user's call, 19 Sep 2026. */
  /*
   * The exit rows, Axiom's shape: a stop, a trailing stop or a target, each
   * with its own slice, stacked with Add. Empty until the user opens them, so
   * a plain market buy still costs one tap. See lib/triggers/rows.ts.
   */
  /*
   * 21 Dec 2026, the user's design: the rows became two cards (take profit,
   * stop loss) plus two order types that preset them — Stop (a buy with the
   * stop on, optionally trailing) and Ladder (a buy that sells in steps).
   * They still compile to the same rows, through the same parseRows().
   */
  const [extra, setExtra] = useState<"stop" | "ladder" | null>(null);
  const [tp, setTp] = useState({ on: false, pct: "30", share: "50" });
  const [sl, setSl] = useState({ on: false, pct: "15" });
  const [trailing, setTrailing] = useState(false);
  const [steps, setSteps] = useState([
    { pct: "50", share: "33" },
    { pct: "100", share: "33" },
    { pct: "200", share: "34" },
  ]);
  const setStep = (i: number, patch: Partial<{ pct: string; share: string }>) =>
    setSteps((prev) => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  /* After an order goes in, the exits it carried are spent: off, not kept
     armed for the next order by accident. The numbers stay as typed. */
  const clearExits = () => {
    setTp((x) => ({ ...x, on: false }));
    /* …except on the Stop tab, where the stop IS the order type. */
    setSl((x) => ({ ...x, on: extra === "stop" }));
  };
  const [receipt, setReceipt] = useState<{ ok: boolean; text: string } | null>(null);
  /*
   * Set only by the 100% preset. "Sell everything" is a quantity instruction,
   * and routing it through the USD box rounds it to the cent and converts it
   * back, leaving a few millionths of a SOL behind.
   */
  const [sellAll, setSellAll] = useState(false);

  /*
   * The ledger holds ONE asset.
   *
   * The left panel became a navigator, so the chart can now show BTC — but
   * lib/account/paper.ts keeps a single `sol` balance with a single cost
   * basis. Buying while another market is open would credit SOL at BTC's
   * price and silently corrupt every downstream number: the position card,
   * the P&L, the equity in the header.
   *
   * GONE, 14 Sep 2026. The ledger holds positions keyed by mint, so a buy
   * credits the coin that was bought. What is tradable is now what has a mint
   * and a price — which is every token on Solana, and none of the Binance
   * majors that exist only as a chart.
   */
  /*
   * The mint this ticket trades. Null for a Binance major, which has no
   * Solana market behind it and therefore nothing to credit a buy to.
   */
  const mint = mintFor(symbol);
  const tradable = mint !== null;

  const buying = side === "buy";
  const value = parseFloat(amount.replace(/,/g, "")) || 0;
  const limitPrice = parseFloat(limit.replace(/,/g, "")) || 0;
  const limiting = orderType === "limit";

  /*
   * Would this limit fill right now?
   *
   * A buy limit is marketable at or ABOVE the market — you are willing to pay
   * more than it costs, so it crosses. A sell limit is marketable at or below.
   * The inverted case is the one that has to rest, and resting is what we
   * cannot do yet.
   */
  const marketable =
    !limiting ||
    !price ||
    limitPrice <= 0 ||
    (buying ? limitPrice >= price : limitPrice <= price);

  /* How far the limit sits from the market, for the hint under the box. */
  const limitGapPct =
    price && limitPrice > 0 ? ((limitPrice - price) / price) * 100 : null;

  const liveHolding = real && mint ? live.tokens?.[mint] : undefined;
  const held = mint
    ? real
      ? liveHolding
        ? Number(liveHolding.amount) / 10 ** liveHolding.decimals
        : 0
      : positionOf(account, mint).qty
    : 0;
  /* A buy spends exactly the dollars typed, fee included (qtyForBudget). */
  const qty = !price
    ? 0
    : sellAll && !buying
      ? held
      : buying
        ? qtyForBudget(value, fillPrice(price, side), account.feeDiscount ?? 0, mint ?? undefined)
        : value / fillPrice(price, side);
  const q =
    price && mint
      ? quote(account, mint, side, qty, price, { depthUsd, slippageBps, symbol: market })
      : null;

  /* Only block on a refusal once the real balance is known. Before hydration
     the account is the opening default, and refusing against it would be a
     refusal about the wrong account. */
  /*
   * A resting limit used to be a refusal. Now it is the point.
   *
   * The message said "nothing is watching the price yet", which was true and
   * is not any more — the engine holds it and fires on the crossing. The
   * refusal is gone and the button changes what it does instead.
   */
  const resting = limiting && limitPrice > 0 && !marketable;

  /*
   * THE EXITS, checked against where the buy will fill: the limit when it
   * rests, the market when it fills now. A stop above that or a target below
   * it would fire the moment the buy lands — refused here, not armed.
   */
  const entryRef = resting ? limitPrice : (price ?? 0);
  const rows: Row[] = !buying
    ? []
    : [
        ...(extra === "ladder"
          ? steps.map((x) => ({ kind: "tp" as const, value: x.pct, amount: x.share }))
          : tp.on
            ? [{ kind: "tp" as const, value: tp.pct, amount: tp.share }]
            : []),
        ...(sl.on ? [{ kind: (extra === "stop" && trailing ? "tsl" : "sl") as RowKind, value: sl.pct, amount: "" }] : []),
      ];
  const parsedExits = parseRows(buying ? rows : [], entryRef);
  const { rules: exitRules, problem: exitProblem, summary: exitsLine } = parsedExits;

  /*
   * WHAT THIS IS WORTH THE MOMENT IT LANDS, from a real route quote at this
   * size (lib/chain/preview.ts). The fomo
   * complaint behind it: "$500 of a $4m robinhood token... ending up with
   * only $468". That number is knowable before the click, so it is shown
   * before the click. Not for a resting order: it fills later, at its price.
   */
  /*
   * THE SAME DOLLARS THE TRADE SENDS. place.ts turns this ticket's qty back
   * into dollars at fillPrice(), so that is what is quoted here — not the
   * local model's notional, which adds a modelled impact and drifts from it.
   * The fee is feeFor() of the same number: $5,000 typed is $24.88 of fee and
   * $4,975.12 into the pool, and the line below must say exactly that.
   */
  const intoPool = buying && price ? qty * fillPrice(price, "buy") : 0;
  /* feeForAccount: a referred account pays 10% less, and the line must say so. */
  const feeMint = mint ?? undefined;
  const cipherFee = buying
    ? feeForAccount(account, intoPool, feeMint)
    : price
      ? feeForAccount(account, qty * price, feeMint)
      : 0;
  /*
   * THE FEE THIS TRADE PAYS, not the best rate on the schedule.
   *
   * The line read "0.50% fee" at every size. The ledger charges fomo's bands,
   * so a $100 buy pays $0.95 — 0.95% — and a $20 buy pays 2%: the label was
   * true only from $190 up, on the one screen where the money leaves. With an
   * amount typed it now states that amount's own fee in dollars and as a
   * share of the trade; with nothing typed it states the rate and where it
   * starts, and the tooltip beside it carries every band.
   */
  const [feeInfo, setFeeInfo] = useState(false);
  const feeBase = buying ? intoPool : price ? qty * price : 0;
  const feeLine =
    cipherFee > 0 && feeBase > 0
      ? `${money(cipherFee)} fee (${((cipherFee / feeBase) * 100).toFixed(2)}%)`
      : mint && MAJOR_MINTS.has(mint)
        ? "0.05% fee from $1,000"
        : "0.50% fee from $190";
  const preview = useTradePreview(
    tradable && !resting && value > 0 ? mint : null,
    side,
    buying ? intoPool : qty,
  );
  const costly = preview !== null && preview.costPct > COSTLY_PCT;

  /*
   * WARNED MEANS DECIDED. The user's call, 28 Sep 2026: once the line above
   * has said the pool takes more than 3%, pressing Buy is the answer — the
   * trade goes through at what the pool gives, and cipher's slippage limit
   * does not refuse it a second time. So when the warning is on screen the
   * order is checked (cash, holdings) without the tolerance, and sent
   * without it.
   */
  const qAccepted =
    costly && price && mint ? quote(account, mint, side, qty, price, { depthUsd, symbol: market }) : null;
  /* The paper ledger has nothing to say about a wallet: the server refuses real orders. */
  const blocked = real ? null : hydrated ? (resting ? null : ((qAccepted ?? q)?.refusal ?? null)) : null;

  /* "Wait for a better price": the Limit tab, one percent the right side of
     the market, for the user to adjust. The order then rests and fills only
     at that price or better — minimum output from the limit, not the pool. */
  function waitForPrice() {
    if (!price) return;
    setOrderType("limit");
    setExtra(null);
    setLimit(String(Number((price * (buying ? 0.99 : 1.01)).toPrecision(6))));
  }

  /** What you can spend on a buy, what the position is worth on a sell. */
  const available = real
    ? !price || live.sol == null || !live.solUsd
      ? null
      : buying
        ? /* 0.01 SOL stays back for network fees and token accounts. */
          Math.max(0, (live.sol - 0.01) * live.solUsd)
        : held * price
    : !hydrated || !price
      ? null
      : buying
        ? maxSpendUsd(account, mint ?? undefined)
        : held * fillPrice(price, "sell");

  function edit(v: string) {
    if (v === "" || /^\d*\.?\d*$/.test(v)) {
      setAmount(v);
      setSellAll(false);
    }
  }

  function preset(n: number) {
    if (buying) {
      setAmount(String(n));
      setSellAll(false);
      return;
    }
    if (!price) return;
    // A percentage of the position, priced back into the box.
    setAmount(((held * fillPrice(price, "sell") * n) / 100).toFixed(2));
    setSellAll(n === 100);
  }

  /** The available line is a button: tapping it spends or sells all of it. */
  function useAvailable() {
    if (available === null || available <= 0) return;
    if (buying) {
      setAmount(available.toFixed(2));
      setSellAll(false);
    } else {
      preset(100);
    }
  }
  /** The slider and the 10/25/50/Max buttons: a share of what is available. */
  function share(n: number) {
    if (available === null || available <= 0) return;
    if (!buying) return preset(n);
    setAmount((Math.floor(available * n) / 100).toFixed(2));
    setSellAll(false);
  }


  async function submit() {
    if (!price) return;

    if (real) {
      if (!mint || sending) return;
      setSending(true);
      try {
      const amt = buying
        ? { kind: "usd" as const, value }
        : sellAll
          ? { kind: "percentOfPosition" as const, value: 100 }
          : { kind: "usd" as const, value };
      setReceipt({ ok: true, text: "Sending… your wallet signs each step." });
      const r = await runLiveOrder({
        mint,
        label: market,
        entry: {
          side,
          trigger: resting ? { kind: "priceAbsolute", value: limitPrice } : null,
          amount: amt,
          slippageBps: costly ? undefined : slippageBps,
        },
        exits: buying ? exitRules : [],
        said: `ticket: ${side} ${sellAll && !buying ? "all" : money(value)} of ${market}${resting ? ` at ${usd(limitPrice)}` : ""}`,
        token: await liveToken(),
        wallet: live.address ?? "",
      });
      refreshLive();
      if (r.ok) {
        setSellAll(false);
        setAmount("");
        clearExits();
      }
      setReceipt(r);
      setTraded((n) => n + 1);
      } finally {
        setSending(false);
      }
      return;
    }

    /*
     * A limit on the wrong side of the market does not trade — it waits.
     *
     * Same machine the prompt bar arms, same state, same alerts row. A ticket
     * and a sentence must never be two different order systems that happen to
     * agree; they are one system with two front doors.
     */
    if (resting) {
      const entryId = newId("t");
      /* Awaited and checked. It was fired and forgotten, so a save that
         failed still showed "Resting." for an order that did not exist. */
      const saved = await armEntry({
        rule: {
          id: entryId,
          trigger: { kind: "priceAbsolute", value: limitPrice },
          amount: buying
            ? { kind: "usd", value }
            : { kind: "tokens", value: qty },
        },
        market: symbol,
        referencePrice: price,
        side,
      });
      if (!saved) {
        setReceipt({ ok: false, text: "I couldn't save that order. Nothing was placed — try again." });
        return;
      }
      /* The exits wait for THIS buy, and freeze to what it actually fills. */
      const exitsOk =
        !(buying && exitRules.length > 0) ||
        (await armExits({ rules: exitRules, market: symbol, parentId: entryId }));
      setSellAll(false);
      setAmount("");
      clearExits();
      setReceipt({
        ok: true,
        text:
          `Resting. I'll ${side} when ${market} reaches ${usd(limitPrice)}.` +
          (exitsOk ? exitsLine : " But the stop loss and target did NOT save — set them again."),
      });
      return;
    }

    const before = account.usdc;
    if (!mint) return;
    const r = await trade({
      mint,
      symbol: market,
      side,
      qty,
      mark: price,
      source: "ticket",
      depthUsd,
      /* Omitted once the user has been warned and bought anyway. */
      slippageBps: costly ? undefined : slippageBps,
    });
    if ("refusal" in r) {
      setReceipt({ ok: false, text: r.refusal });
      return;
    }
    /*
     * The receipt names the RESULTING CASH BALANCE, which is the only thing
     * the user actually wants confirmed after pressing a button that moves
     * money — and the all-in price, so quantity × price is exactly the cash
     * that moved and nothing looks unaccounted for.
     */
    /* Exits on a market buy: sized to the tokens this fill delivered, bound
       to what was paid, parented to the fill so they read as targets. */
    const exitsOk =
      !(buying && exitRules.length > 0) ||
      (await armExits({
        rules: exitRules.map((x) => ({ ...x, amount: { kind: "tokens" as const, value: r.fill.qty } })),
        market: symbol,
        entryPrice: allInPrice(r.fill),
        parentId: r.fill.id,
      }));
    /* The cash that ACTUALLY moved, from the fill. The preview's figure was
       priced before the route quote, and can differ from what was booked. */
    const notional = r.fill.qty * r.fill.price;
    const cash = buying ? notional + r.fill.feeUsd : notional - r.fill.feeUsd;
    setSellAll(false);
    setAmount("");
    clearExits();
    setReceipt({
      ok: true,
      text:
        `${buying ? "Bought" : "Sold"} ${r.fill.qty.toFixed(4)} ${market} at ` +
        `${usd(allInPrice(r.fill))}. Cash is now ${money(buying ? before - cash : before + cash)}.` +
        (buying
          ? ""
          : ` Booked ${r.fill.realisedUsd >= 0 ? "+" : "−"}${money(r.fill.realisedUsd)}.`) +
        (exitsOk ? exitsLine : " But the stop loss and target did NOT save — you are holding this unprotected. Set them again."),
    });
  }

  /*
   * THE TICKET OF 21 DEC 2026, the user's design: Buy/Sell, then the order
   * type, then what you pay, the price it waits for, what you get, the exit
   * plan, and the costs — top to bottom in the order a trader decides them.
   * Every number and every action below is the same as before; only the
   * screen changed.
   */
  const fmtLimit = (p: number) => String(Number(p.toPrecision(p >= 1 ? 6 : 4)));
  const slice = (pct: string, share: string, kind: "tp" | "sl") => {
    const p = Number(pct);
    if (!entryRef || !Number.isFinite(p) || p <= 0) return "";
    return usd(kind === "tp" ? entryRef * (1 + p / 100) : entryRef * (1 - p / 100));
  };
  const tabs = buying ? (["market", "limit", "stop", "ladder"] as const) : (["market", "limit"] as const);
  const mode = extra ?? orderType;

  return (
    <section aria-label="Place an order" className="deck-ticket flex shrink-0 flex-col rounded-[14px] border border-line bg-panel p-3.5">
      <div className="grid grid-cols-2 rounded-full border border-line bg-ink p-1">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            onClick={() => {
              setSide(s);
              setAmount("");
              setSellAll(false);
              setReceipt(null);
              if (s === "sell") setExtra(null);
            }}
            aria-pressed={side === s}
            className={`min-h-[36px] rounded-full text-[14px] font-semibold capitalize transition-colors ${
              side === s
                ? s === "buy"
                  ? "bg-[rgba(43,196,106,0.16)] text-[#5fe39a]"
                  : "bg-[rgba(242,85,59,0.16)] text-[#ff8a73]"
                : "text-ash hover:text-champagne"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div role="tablist" className="mt-3.5 flex gap-[18px] border-b border-line text-[13px]">
        {tabs.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={mode === t}
            onClick={() => {
              setReceipt(null);
              if (t === "stop" || t === "ladder") {
                setOrderType("market");
                setLimit("");
                setExtra(t);
                if (t === "stop") setSl((x) => ({ ...x, on: true }));
                return;
              }
              setExtra(null);
              setOrderType(t);
              if (t === "market") setLimit("");
              if (t === "limit" && price) setLimit(fmtLimit(price));
            }}
            className={`-mb-px min-h-9 border-b-2 capitalize transition-colors ${
              mode === t ? "border-champagne font-semibold text-champagne" : "border-transparent text-ash hover:text-champagne"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {extra && (
        <p className="mt-2 text-[12px] leading-snug text-ash">
          {extra === "stop"
            ? "Buy now with a stop loss already set. Turn on trailing to follow the price up."
            : "Buy now and sell in steps as it rises. Each step is a share of what you bought."}
        </p>
      )}

      {/* ---- what you pay ---- */}
      <div className="mt-3.5 rounded-xl border border-line bg-slate px-3.5 py-3">
        <div className="flex justify-between text-[12px] text-ash">
          <label htmlFor="tk-amount">{buying ? "You pay" : "You sell"}</label>
          <button onClick={useAvailable} disabled={available === null || available <= 0} className="hover:text-champagne">
            {buying ? "Balance" : "Holding"}{" "}
            <span className="font-mono text-champagne">{available === null ? "—" : money(available)}</span>
          </button>
        </div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <span className={`font-mono text-[28px] font-medium ${value > 0 ? "text-champagne" : "text-mute"}`}>$</span>
          <input
            id="tk-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => edit(e.target.value)}
            placeholder="0.00"
            aria-label={buying ? "Amount to spend in dollars" : "Amount to sell in dollars"}
            className="min-w-0 flex-1 bg-transparent font-mono text-[28px] font-medium tabular-nums text-champagne placeholder:text-mute focus:outline-none"
          />
          {/* The ticket is priced in dollars on every path; a picker with one
              choice is not a choice, so this is a label. */}
          <span className="shrink-0 rounded-full border border-line bg-panel px-2.5 py-1.5 text-[13px] text-champagne">USD</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          aria-label="Share of balance"
          disabled={available === null || available <= 0}
          value={available && available > 0 ? Math.min(100, Math.round((value / available) * 100)) : 0}
          onChange={(e) => share(Number(e.target.value))}
          className="deck-range mt-3.5 w-full"
        />
        <div className="mt-2.5 grid grid-cols-4 gap-1.5">
          {[10, 25, 50, 100].map((n) => (
            <button
              key={n}
              onClick={() => share(n)}
              disabled={available === null || available <= 0}
              className="min-h-[30px] rounded-lg border border-line font-mono text-[12px] text-ash transition-colors hover:text-champagne disabled:opacity-50"
            >
              {n === 100 ? "Max" : `${n}%`}
            </button>
          ))}
        </div>
      </div>

      {/* ---- the price it waits for ---- */}
      {limiting && (
        <div className="mt-2 rounded-xl border border-line bg-slate px-3.5 py-3">
          <div className="flex justify-between text-[12px] text-ash">
            <label htmlFor="tk-limit">{buying ? "Buy" : "Sell"} when price hits</label>
            {limitGapPct !== null && (
              <span className={`font-mono ${marketable ? "text-ash" : buying ? "text-up" : "text-down"}`}>
                {limitGapPct >= 0 ? "+" : "−"}
                {Math.abs(limitGapPct).toFixed(1)}% from now{marketable && limitPrice > 0 ? " · fills now" : ""}
              </span>
            )}
          </div>
          <input
            id="tk-limit"
            inputMode="decimal"
            value={limit}
            onChange={(e) => {
              if (e.target.value === "" || /^\d*\.?\d*$/.test(e.target.value)) {
                setLimit(e.target.value);
                setReceipt(null);
              }
            }}
            placeholder="0.00"
            className="mt-1.5 w-full bg-transparent font-mono text-[18px] tabular-nums text-champagne placeholder:text-mute focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[0, 2, 5, 8, 15].map((d) => {
              const target = price ? price * (1 + ((buying ? -1 : 1) * d) / 100) : 0;
              const on = price ? Math.abs(limitPrice - target) / price < 0.0005 : false;
              return (
                <button
                  key={d}
                  onClick={() => price && setLimit(fmtLimit(target))}
                  className={`min-h-7 rounded-full border px-2.5 font-mono text-[12px] transition-colors ${
                    on ? "border-[#2a3558] bg-panel text-champagne" : "border-line text-ash hover:text-champagne"
                  }`}
                >
                  {d === 0 ? "Now" : `${buying ? "−" : "+"}${d}%`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ---- what you get ---- */}
      <div className="mt-3 flex items-center justify-between px-0.5 text-[13px]">
        <span className="text-ash">You receive about</span>
        <span className="font-mono text-[15px] text-champagne">
          {!price || value <= 0
            ? "—"
            : buying
              ? `${compactWords(qty)} ${market}`
              : money(Math.max(0, qty * price - cipherFee))}
        </span>
      </div>

      {/* ---- the exit plan: real exits through lib/triggers/rows.ts ---- */}
      {buying && (
        <fieldset className="mt-3.5">
          <legend className="px-0.5 text-[12px] text-ash">Exit plan</legend>
          {extra === "ladder" && (
            <div className="mt-2 flex flex-col gap-1.5">
              {steps.map((s, i) => (
                <div key={i} className="flex items-center gap-1.5 rounded-xl border border-up/35 bg-up/5 px-3 py-2 text-[12px]">
                  <span className="w-12 text-ash">Step {i + 1}</span>
                  <span className="text-ash">sell</span>
                  <input
                    value={s.share}
                    onChange={(e) => setStep(i, { share: e.target.value.replace(/[^\d.]/g, "") })}
                    inputMode="decimal"
                    aria-label={`Step ${i + 1} share of position`}
                    className="w-9 rounded border border-line bg-panel px-1 text-right font-mono text-champagne"
                  />
                  <span className="text-ash">% at +</span>
                  <input
                    value={s.pct}
                    onChange={(e) => setStep(i, { pct: e.target.value.replace(/[^\d.]/g, "") })}
                    inputMode="decimal"
                    aria-label={`Step ${i + 1} rise`}
                    className="w-12 rounded border border-line bg-panel px-1 text-right font-mono text-up"
                  />
                  <span className="text-ash">%</span>
                  <span className="ml-auto font-mono text-[11px] text-ash">{slice(s.pct, s.share, "tp")}</span>
                </div>
              ))}
            </div>
          )}
          <div className={`mt-2 grid gap-2 ${extra === "ladder" ? "grid-cols-1" : "grid-cols-2"}`}>
            {extra !== "ladder" && (
              <ExitCard
                tone="up"
                title="Take profit"
                on={tp.on}
                onToggle={(on) => setTp({ ...tp, on })}
                sign="+"
                pct={tp.pct}
                onPct={(pct) => setTp({ ...tp, pct, on: true })}
                share={tp.share}
                onShare={(share) => setTp({ ...tp, share, on: true })}
                at={slice(tp.pct, tp.share, "tp")}
              />
            )}
            <ExitCard
              tone="down"
              title={extra === "stop" && trailing ? "Trailing stop" : "Stop loss"}
              on={sl.on}
              onToggle={(on) => setSl({ ...sl, on })}
              sign="−"
              pct={sl.pct}
              onPct={(pct) => setSl({ ...sl, pct, on: true })}
              share="100"
              at={extra === "stop" && trailing ? "under the high" : slice(sl.pct, "100", "sl")}
            />
          </div>
          {extra === "stop" && (
            <label className="mt-2 flex items-center gap-2 px-0.5 text-[12px] text-ash">
              <input type="checkbox" checked={trailing} onChange={(e) => setTrailing(e.target.checked)} className="accent-[#6b85ff]" />
              Trailing: the stop follows the price up and never moves down
            </label>
          )}
          {exitProblem && <p className="mt-2 text-[11.5px] font-semibold text-down">{exitProblem}</p>}
          {!exitProblem && parsedExits.warning && (
            <p className="mt-2 text-[11.5px] font-semibold text-accent">{parsedExits.warning}</p>
          )}
        </fieldset>
      )}

      {/* ---- costs ---- */}
      <dl className="relative mt-3.5 grid grid-cols-[auto_auto] justify-between gap-y-[7px] px-0.5 text-[12px]">
        <dt className="text-ash">Price impact</dt>
        <dd className="text-right font-mono">
          {preview && !resting && value > 0 ? `${preview.costPct.toFixed(2)}%` : "—"}
        </dd>
        <dt className="text-ash">Max slippage</dt>
        <dd className="text-right font-mono">
          <button
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            className="rounded-md border border-line px-1.5 text-champagne"
          >
            {(slippageBps / 100).toFixed(1)}% ✎
          </button>
        </dd>
        <dt className="text-ash">Fee</dt>
        <dd className="text-right">
          <button
            type="button"
            onClick={() => setFeeInfo((o) => !o)}
            aria-expanded={feeInfo}
            className="font-mono text-champagne"
            title="How the fee is worked out"
          >
            {feeLine} ⓘ
          </button>
        </dd>

        {settingsOpen && (
          /* Opaque: translucent over a wallpaper, and a menu you can read
             the ticket through is not a menu. */
          <div className="absolute inset-x-0 top-full z-30 mt-1.5 rounded-xl border border-line bg-ink p-3 shadow-2xl">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] text-ash">Max slippage</span>
              <span className="font-mono text-[11px] tabular-nums text-champagne">{(slippageBps / 100).toFixed(2)}%</span>
            </div>
            <div className="mt-1.5 flex gap-1">
              {SLIPPAGE_PRESETS.map((bps) => (
                <button
                  key={bps}
                  onClick={() => setSlippageBps(bps)}
                  aria-pressed={slippageBps === bps}
                  className={`flex-1 rounded-lg border py-1 font-mono text-[11px] tabular-nums transition-colors ${
                    slippageBps === bps ? "border-accent/50 bg-accent/10 text-accent" : "border-line bg-slate text-ash hover:text-champagne"
                  }`}
                >
                  {bps / 100}%
                </button>
              ))}
            </div>
            <label className="mt-3 flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                checked={privateSubmission}
                onChange={(e) => setPrivateSubmission(e.target.checked)}
                className="mt-0.5 accent-[#6b85ff]"
              />
              <span className="text-[11px] leading-snug text-ash">
                <b className="font-bold text-champagne">Private submission</b>
                <br />
                Hides the order until it lands, so nothing can trade in front of it.
              </span>
            </label>
            {/* Paper models impact from book depth and has no mempool to be
                private from: stored, shown and enforced against the model;
                real with the relayer. */}
            <p className="mt-2.5 border-t border-hairline pt-2 text-[10px] leading-relaxed text-mute">
              Applied to the impact model on paper. Real routing lands with the Solana engine.
            </p>
          </div>
        )}
      </dl>
      {feeInfo && (
        <p className="mt-1.5 px-0.5 text-[12px] leading-relaxed text-ash">
          {mint && MAJOR_MINTS.has(mint)
            ? "SOL, BTC and ETH: 0.05% from $1,000; under $1,000 the usual fee, capped at $0.50. A referral code takes 10% off."
            : "Under $5: $0.10 · $5–$47.50: 2% · $47.50–$190: $0.95 · $190 and up: 0.50%. A referral code takes 10% off."}
          {account.feeDiscount ? " Your referral discount is applied." : ""}
        </p>
      )}

      {/* The pool's cost only when it is the user's call: an ordinary trade
          needs no line. */}
      {preview && costly && !resting && value > 0 && (
        <div className="mt-3 rounded-xl border border-down/40 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-champagne">
          {buying ? (
            <>
              Your {usd(value)} → ≈ {compactWords(preview.out)} {market}, worth{" "}
              <b>{money(preview.worthNowUsd)}</b> right now. Where the{" "}
              {money(Math.max(0, value - preview.worthNowUsd))} goes: {money(cipherFee)} cipher fee,{" "}
              {money(Math.max(0, preview.size - preview.worthNowUsd))} to the pool
              {preview.costPct >= 0.05 ? ` (${preview.costPct.toFixed(1)}%)` : ""}.
            </>
          ) : (
            <>
              Selling gets ≈ <b>{money(Math.max(0, preview.out - cipherFee))}</b> into your cash, after{" "}
              {money(cipherFee)} cipher fee
              {preview.costPct >= 0.05 ? ` — the pool pays ${preview.costPct.toFixed(1)}% under the price right now` : ""}.
            </>
          )}{" "}
          This pool is thin for that size.{" "}
          <button onClick={waitForPrice} className="font-semibold text-action underline-offset-2 hover:underline">
            Wait for a better price
          </button>{" "}
          or trade smaller.
        </div>
      )}

      <button
        disabled={sending || !tradable || !price || !!blocked || !!exitProblem || value <= 0 || (limiting && limitPrice <= 0)}
        onClick={() => void submit()}
        className={`mt-3.5 min-h-[54px] rounded-xl text-[17px] font-semibold transition-transform active:scale-[0.985] disabled:cursor-not-allowed ${
          !tradable || !price || !!blocked || value <= 0 || (limiting && limitPrice <= 0)
            ? "border border-line bg-slate text-ash"
            : buying
              ? "bg-[#22b562] text-[#04210f] hover:bg-[#2bc46a]"
              : "bg-[#e5533a] text-white hover:bg-[#f2603f]"
        }`}
      >
        {!tradable
          ? `${market} is chart-only`
          : resting
            ? `Place limit ${buying ? "buy" : "sell"} at ${usd(limitPrice)}`
            : `${buying ? "Buy" : "Sell"} ${market}${limiting && marketable && limitPrice > 0 ? " at limit" : ""}`}
      </button>
      <p className="mt-2.5 text-center text-[12px] text-ash">
        {real ? "Settles onchain · you get a transaction link" : "Paper money · nothing touches the chain"}
      </p>

      {/* A disabled button with no reason beside it is the worst state a
          ticket has. */}
      {blocked && value > 0 && (
        <p className="mt-2.5 rounded-xl border border-down/40 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-champagne">
          {blocked}
        </p>
      )}

      {receipt && (
        <p
          className={`mt-2.5 rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed text-champagne ${
            receipt.ok ? "border-accent/40 bg-accent/10" : "border-down/40 bg-down/10"
          }`}
        >
          {receipt.text}
        </p>
      )}

      {real && live.address && (
        <LivePositions wallet={live.address} token={liveToken} version={traded} onTraded={refreshLive} />
      )}
      {real && live.address && (
        <LiveOrders wallet={live.address} token={liveToken} label={(m) => (m === mint ? market : `${m.slice(0, 4)}…`)} />
      )}
    </section>
  );
}

/** One side of the exit plan: a take profit or a stop, as the design draws it. */
function ExitCard({
  tone,
  title,
  on,
  onToggle,
  sign,
  pct,
  onPct,
  share,
  onShare,
  at,
}: {
  tone: "up" | "down";
  title: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  sign: "+" | "−";
  pct: string;
  onPct: (v: string) => void;
  share: string;
  onShare?: (v: string) => void;
  at: string;
}) {
  const colour = tone === "up" ? "text-up" : "text-down";
  return (
    <div
      className={`rounded-xl border px-3 py-2.5 transition-colors ${
        on ? (tone === "up" ? "border-up/35 bg-up/5" : "border-down/35 bg-down/5") : "border-line"
      }`}
    >
      <label className="flex items-center gap-2 text-[12px] text-ash">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => onToggle(e.target.checked)}
          className={tone === "up" ? "accent-[#2bc46a]" : "accent-[#f2553b]"}
        />
        {title}
      </label>
      <div className={`mt-1.5 flex items-baseline font-mono text-[16px] ${on ? colour : "text-mute"}`}>
        {sign}
        <input
          value={pct}
          onChange={(e) => onPct(e.target.value.replace(/[^\d.]/g, ""))}
          inputMode="decimal"
          aria-label={`${title} percent`}
          style={{ width: `${Math.max(1, pct.length) + 0.4}ch` }}
          className="bg-transparent focus:outline-none"
        />
        %
      </div>
      <div className="font-mono text-[11px] text-ash">
        sell{" "}
        {onShare ? (
          <>
            <input
              value={share}
              onChange={(e) => onShare(e.target.value.replace(/[^\d.]/g, ""))}
              inputMode="decimal"
              aria-label={`${title} share of position`}
              className="w-7 bg-transparent text-right text-champagne focus:outline-none"
            />
            %
          </>
        ) : (
          "all"
        )}
        {at ? ` · ${at}` : ""}
      </div>
    </div>
  );
}
