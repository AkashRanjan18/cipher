"use client";

import { FeeTagIcon } from "@/components/ui/fee-tag-icon";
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
import { parseRows, EMPTY_ROW, ROW_LABEL, type Row, type RowKind } from "@/lib/triggers/rows";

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
 * Presets switch units with the side. Dollars are the wrong question on a
 * sell — nobody thinks "$500 of my position", they think "half".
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

const BUY_PRESETS = [10, 100, 500, 1000];
const SELL_PRESETS = [25, 50, 75, 100];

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
  const [rows, setRows] = useState<Row[]>([]);
  /** One field of one row, kept immutable so React sees the change. */
  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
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
        setRows([]);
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
      setRows([]);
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
    setRows([]);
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

  return (
    /*
     * shrink-0 and NO overflow: the column around this scrolls now, not the
     * ticket. See the aside in terminal.tsx.
     *
     * [&>*]:shrink-0 on the children stays, and is not decoration. In a flex
     * column, children are free to compress to fit — and a child carrying
     * overflow-hidden has no content floor to push back with. The position
     * card once collapsed to 2.65px tall: present in the DOM, correct in every
     * number, and invisible.
     */
    <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-line bg-panel p-2 [&>*]:shrink-0">
      {/*
        * Order type sits ABOVE side, because it is the wider decision: it
        * changes what the ticket asks you for, while side only changes which
        * direction the same question runs in. A segmented strip rather than
        * two more big buttons — three stacked pairs of equal-weight buttons
        * and the eye has no idea which one is the primary control.
        */}
      <div className="flex gap-0.5 rounded-lg bg-slate p-0.5">
        {(["market", "limit"] as const).map((t) => (
          <button
            key={t}
            onClick={() => {
              setOrderType(t);
              setReceipt(null);
              if (t === "market") setLimit("");
              // Seed the box with the live price so the first edit is a nudge
              // from where the market actually is, not a guess from zero.
              if (t === "limit" && price) setLimit(price.toFixed(price >= 1 ? 2 : 6));
            }}
            aria-pressed={orderType === t}
            className={`flex-1 rounded-md py-1 font-sans text-[11.5px] font-bold capitalize transition-colors ${
              orderType === t ? "bg-raised text-champagne" : "text-ash hover:text-champagne"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/*
        * ONE STRIP, not two buttons in a grid.
        *
        * Side is a toggle between two states of the same control, and two
        * separately bordered cards read as two independent things you could
        * somehow have both of. Filling the active half and leaving the other
        * transparent is the shape every exchange uses, and it makes the
        * current side legible without reading either word.
        */}
      <div className="grid grid-cols-2 gap-2">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            onClick={() => {
              setSide(s);
              setAmount("");
              setSellAll(false);
              setReceipt(null);
            }}
            aria-pressed={side === s}
            className={`h-11 rounded-xl font-display text-[17px] capitalize transition-colors ${
              side === s
                ? s === "buy"
                  ? "bg-up-soft text-up"
                  : "bg-down-soft text-down"
                : "bg-slate text-mute hover:text-champagne"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {limiting && (
        <div>
          <div className="flex items-center gap-2 rounded-xl border border-line bg-slate px-3.5 py-2 focus-within:border-accent/50">
            <label
              htmlFor="tk-limit"
              className="shrink-0 font-sans text-[10px] font-bold uppercase tracking-[0.11em] text-ash"
            >
              Limit
            </label>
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
              className="min-w-0 flex-1 bg-transparent text-right font-mono text-[15px] font-bold tabular-nums text-champagne placeholder:text-ash focus:outline-none"
            />
          </div>
          {/* Distance from the market, signed and coloured. A price in
              isolation says nothing; the gap is the whole decision. */}
          {limitGapPct !== null && (
            <p
              className={`mt-1 px-1 font-mono text-[10.5px] tabular-nums ${
                marketable ? "text-ash" : buying ? "text-down" : "text-up"
              }`}
            >
              {limitGapPct >= 0 ? "+" : "−"}
              {Math.abs(limitGapPct).toFixed(2)}% vs market
              {marketable && limitPrice > 0 ? " · fills now" : ""}
            </p>
          )}
        </div>
      )}

      <div className="flex h-16 items-center rounded-xl bg-slate px-4 ring-accent/40 focus-within:ring-1">
        <div className="flex w-full items-baseline gap-1.5">
          <span
            className={`font-display text-[30px] leading-none ${
              value > 0 ? "text-champagne" : "text-mute"
            }`}
          >
            $
          </span>
          <input
            id="tk-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => edit(e.target.value)}
            placeholder="0"
            aria-label={buying ? "Amount to spend in dollars" : "Amount to sell in dollars"}
            className="min-w-0 flex-1 bg-transparent font-display text-[30px] leading-none tabular-nums text-champagne placeholder:text-mute focus:outline-none"
          />
          <span className="shrink-0 text-[14px] tabular-nums text-mute">
            {/* Blank until there is a quantity: the "0" in the box already
                asks for an amount, and saying it twice crowded the field. */}
            {price && qty > 0 ? `${qty.toFixed(4)} ${market}` : ""}
          </span>
        </div>
      </div>

      <div className="relative flex items-center gap-2">
        {(buying ? BUY_PRESETS : SELL_PRESETS).map((n) => (
          <button
            key={n}
            onClick={() => preset(n)}
            className="h-9 flex-1 rounded-lg bg-slate text-[15px] font-bold text-champagne transition-colors hover:bg-raised"
          >
            {buying ? `$${n}` : `${n}%`}
          </button>
        ))}

        {/*
          * The gear, where fomo puts it: beside the presets, out of the path.
          *
          * Slippage and routing do not belong in the main flow. Most people
          * set them worse than the default would have been, and on a public
          * mempool a wide tolerance is not a safety margin — it is the budget
          * you are offering a sandwich bot. Pick well, hide it, let the ones
          * who know go looking.
          */}
        <button
          onClick={() => setSettingsOpen((o) => !o)}
          aria-expanded={settingsOpen}
          aria-label="Execution settings"
          title={`${(slippageBps / 100).toFixed(2)}% slippage · ${privateSubmission ? "private" : "public"}`}
          className={`grid h-9 w-5 shrink-0 place-items-center rounded-lg font-mono text-[14px] transition-colors ${
            settingsOpen ? "text-accent" : "text-ash hover:text-champagne"
          }`}
        >
          ⚙
        </button>

        {settingsOpen && (
          /* bg-ink, not bg-panel — see settings-menu.tsx: a panel goes
             translucent over a wallpaper, and a menu you can read the ticket
             through is not a menu. */
          <div className="absolute right-0 top-full z-30 mt-1.5 w-full rounded-xl border border-line bg-ink p-3 shadow-2xl">
            <div className="flex items-baseline justify-between">
              <span className="font-sans text-[10px] font-bold uppercase tracking-[0.11em] text-ash">
                Max slippage
              </span>
              <span className="font-mono text-[11px] tabular-nums text-champagne">
                {(slippageBps / 100).toFixed(2)}%
              </span>
            </div>

            <div className="mt-1.5 flex gap-1">
              {SLIPPAGE_PRESETS.map((bps) => (
                <button
                  key={bps}
                  onClick={() => setSlippageBps(bps)}
                  aria-pressed={slippageBps === bps}
                  className={`flex-1 rounded-lg border py-1 font-mono text-[11px] tabular-nums transition-colors ${
                    slippageBps === bps
                      ? "border-accent/50 bg-accent/10 text-accent"
                      : "border-line bg-slate text-ash hover:text-champagne"
                  }`}
                >
                  {bps / 100}%
                </button>
              ))}
            </div>

            {/* Routing. Private is the default and the label says what it
                buys, because "private submission" means nothing to anyone who
                has not already been sandwiched. */}
            <label className="mt-3 flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                checked={privateSubmission}
                onChange={(e) => setPrivateSubmission(e.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className={`mt-px grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[4px] border text-[9px] font-bold transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${
                  privateSubmission
                    ? "border-action bg-action text-white"
                    : "border-line bg-slate text-transparent"
                }`}
              >
                ✓
              </span>
              <span className="font-sans text-[11px] leading-snug text-ash">
                <b className="font-bold text-champagne">Private submission</b>
                <br />
                Hides the order until it lands, so nothing can trade in front of it.
              </span>
            </label>

            {/* cipher: neither setting reaches an execution path yet — the
                paper account models impact from book depth, and there is no
                mempool to be private from. They are stored, shown, and
                enforced against the impact model; they become real with the
                relayer. */}
            <p className="mt-2.5 border-t border-hairline pt-2 font-sans text-[10px] leading-relaxed text-mute">
              Applied to the impact model on paper. Real routing lands with the
              Solana engine.
            </p>
          </div>
        )}
      </div>

      {/* What you can actually use, and a one-tap way to use all of it. */}
      <button
        onClick={useAvailable}
        disabled={available === null || available <= 0}
        className="-mt-1 self-start pl-2 text-[14px] text-ash transition-colors hover:text-champagne disabled:text-mute"
      >
        {available === null ? "—" : `${money(available)} available`}
      </button>

      {/* Only when it costs more than COSTLY_PCT (3%) to the pool — the
          user's call: an ordinary trade needs no line. */}
      {preview && costly && !resting && value > 0 && (
        <div
          className={`rounded-xl border px-3 py-2 font-sans text-[11.5px] leading-relaxed ${
            costly ? "border-down/40 bg-down/10 text-champagne" : "border-line text-ash"
          }`}
        >
          {/*
            * EVERY DOLLAR ACCOUNTED FOR. cipher's 0.5% (or the $0.95 floor)
            * comes off first; what is left goes to the pool, and the pool's
            * cut is the gap to what the tokens are worth right now. The three
            * add back up to what was typed — the user asked for exactly this,
            * 28 Sep 2026.
            */}
          {buying ? (
            <>
              Your {usd(value)} → ≈ {compactWords(preview.out)} {market}, worth{" "}
              <b className="text-champagne">{money(preview.worthNowUsd)}</b> right now. Where the{" "}
              {money(Math.max(0, value - preview.worthNowUsd))} goes: {money(cipherFee)} cipher fee,{" "}
              {money(Math.max(0, preview.size - preview.worthNowUsd))} to the pool
              {preview.costPct >= 0.05 ? ` (${preview.costPct.toFixed(1)}%)` : ""}.
            </>
          ) : (
            <>
              Selling gets ≈ <b className="text-champagne">{money(Math.max(0, preview.out - cipherFee))}</b>{" "}
              into your cash, after {money(cipherFee)} cipher fee
              {preview.costPct >= 0.05 ? ` — the pool pays ${preview.costPct.toFixed(1)}% under the price right now` : ""}.
            </>
          )}
          {costly && (
            <>
              {" "}This pool is thin for that size.{" "}
              <button onClick={waitForPrice} className="font-semibold text-action underline-offset-2 hover:underline">
                Wait for a better price
              </button>{" "}
              or trade smaller.
            </>
          )}
        </div>
      )}

      {buying && (
        /*
         * THE EXITS, STACKABLE — the user's call, 21 Oct 2026, from Axiom's
         * ticket. Each row is a sell that waits in Pending; Add makes a
         * ladder. Collapsed to one line until asked for, because a market buy
         * must stay one tap for the people who want nothing else.
         */
        <div className="flex flex-col gap-2">
          {rows.length === 0 ? (
            <button
              onClick={() => setRows([{ ...EMPTY_ROW }])}
              className="flex items-center justify-between rounded-xl border border-dashed border-line px-3 py-2 font-sans text-[12px] text-ash transition-colors hover:border-action hover:text-champagne"
            >
              <span>Set a stop loss or target</span>
              <span className="text-[15px] leading-none text-mute">+</span>
            </button>
          ) : (
            <>
              {rows.map((row, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  {/* The kind. Three words, not a dropdown: a dropdown hides
                      two of the three things this panel is for. */}
                  <div className="flex shrink-0 overflow-hidden rounded-lg border border-line">
                    {(["sl", "tp", "tsl"] as RowKind[]).map((k) => (
                      <button
                        key={k}
                        onClick={() => setRow(i, { kind: k })}
                        aria-pressed={row.kind === k}
                        className={`px-2 py-1.5 font-sans text-[10.5px] font-bold uppercase tracking-wide transition-colors ${
                          row.kind === k
                            ? k === "tp"
                              ? "bg-up/15 text-up"
                              : "bg-down/15 text-down"
                            : "text-mute hover:text-ash"
                        }`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>

                  {/* Percent unless you type a $. Said in the placeholder, so
                      the rule is visible rather than remembered. */}
                  <label className="flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-line bg-slate px-2 py-1.5 focus-within:border-action">
                    <input
                      value={row.value}
                      onChange={(e) => setRow(i, { value: e.target.value.replace(/[^\d.,$]/g, "") })}
                      inputMode="decimal"
                      placeholder={
                        /* The example level is taken from THIS market's price.
                           "$120" and "$90" were SOL's neighbourhood once; on a
                           coin at $0.003 they showed a stop at $90. */
                        entryRef > 0
                          ? row.kind === "tp"
                            ? `+50% or ${usd(entryRef * 1.5)}`
                            : `10% or ${usd(entryRef * 0.9)}`
                          : row.kind === "tp"
                            ? "+50%"
                            : "10%"
                      }
                      aria-label={`${ROW_LABEL[row.kind]} level`}
                      className="min-w-0 flex-1 bg-transparent font-sans text-[13px] font-bold text-champagne outline-none placeholder:text-[11.5px] placeholder:font-medium placeholder:text-mute"
                    />
                  </label>

                  {/* How much of the position this rung sells. Blank is all. */}
                  <label className="flex w-[72px] shrink-0 items-center gap-0.5 rounded-lg border border-line bg-slate px-2 py-1.5 focus-within:border-action">
                    <input
                      value={row.amount}
                      onChange={(e) => setRow(i, { amount: e.target.value.replace(/[^\d.]/g, "") })}
                      inputMode="decimal"
                      placeholder="100"
                      aria-label={`${ROW_LABEL[row.kind]} amount, percent of position`}
                      className="min-w-0 flex-1 bg-transparent font-sans text-[13px] font-bold text-champagne outline-none placeholder:font-medium placeholder:text-mute"
                    />
                    <span className="font-sans text-[11px] text-mute">%</span>
                  </label>

                  <button
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    aria-label={`Remove ${ROW_LABEL[row.kind]}`}
                    className="shrink-0 px-1.5 py-1.5 font-sans text-[13px] text-mute transition-colors hover:text-down"
                  >
                    ✕
                  </button>
                </div>
              ))}

              <button
                onClick={() => setRows([...rows, { ...EMPTY_ROW, kind: "tp" }])}
                className="self-start font-sans text-[11.5px] font-semibold text-action transition-opacity hover:opacity-80"
              >
                + Add another
              </button>
            </>
          )}

          {exitProblem && (
            <p className="font-sans text-[11px] font-semibold text-down">{exitProblem}</p>
          )}
          {!exitProblem && parsedExits.warning && (
            <p className="font-sans text-[11px] font-semibold text-accent">{parsedExits.warning}</p>
          )}
        </div>
      )}

      <button
        // A limit order with no limit price would fall through and submit as
        // a market order — the one substitution a ticket must never make.
        disabled={
          sending || !tradable || !price || !!blocked || !!exitProblem || value <= 0 || (limiting && limitPrice <= 0)
        }
        onClick={() => void submit()}
        /*
         * NEUTRAL WHEN IT CANNOT BE PRESSED, coloured only when it can.
         *
         * A saturated green button that does nothing is the worst affordance
         * on the screen — it is the brightest thing in the panel and it is a
         * dead end. Disabled it reads as the surface it sits on, which is what
         * the reference does and what makes the live state mean something.
         */
        /* font-sans: this button prints the ticker, and the display face
           renders a capital A as a lowercase one — "Buy PAID" came out as
           "Buy PaID". See chart-header.tsx. */
        className={`h-12 rounded-xl font-sans text-[17px] font-semibold transition-transform active:scale-[0.985] disabled:cursor-not-allowed ${
          !tradable || !price || !!blocked || value <= 0 || (limiting && limitPrice <= 0)
            ? "border border-line bg-slate text-ash"
            : buying
              ? "bg-up text-ink"
              : "bg-down text-ink"
        }`}
      >
        {!tradable
          ? `${market} is chart-only`
          : resting
            ? `Rest ${buying ? "buy" : "sell"} at ${usd(limitPrice)}`
            : `${buying ? "Buy" : "Sell"} ${market}${limiting && marketable && limitPrice > 0 ? " at limit" : ""}`}
      </button>

      {/*
        * The rate, on the ticket, where the money leaves.
        *
        * fomo puts "Lowest fees: 0.05%" here. cipher states the number and not
        * the superlative: "lowest" is a claim that has to stay true against
        * every competitor forever, and the first day it is not, it is a lie on
        * the screen where someone is spending money. The same reasoning is
        * already written against the fee strip in the left panel.
        */}
      <div className="-mt-0.5 flex items-center gap-2 px-1.5">
        <FeeTagIcon className="text-action" />
        <span className="text-[13px] font-semibold text-action">
          {feeLine}{" "}
          <span className="font-normal text-ash">
            {account.feeDiscount ? "· referral discount applied" : "· 10% off with a referral code"}
          </span>
        </span>
        {/* A button, not a hover tooltip: phones have no hover, so the
            fee bands behind a `title` were unreachable on every phone. */}
        <button
          type="button"
          onClick={() => setFeeInfo((o) => !o)}
          aria-expanded={feeInfo}
          aria-label="How the fee is worked out"
          className={`ml-auto font-mono text-[15px] ${feeInfo ? "text-champagne" : "text-ash"}`}
        >
          ⓘ
        </button>
      </div>
      {feeInfo && (
        <p className="-mt-1 px-1.5 font-sans text-[12px] leading-relaxed text-ash">
          {mint && MAJOR_MINTS.has(mint)
            ? "SOL, BTC and ETH: 0.05% from $1,000; under $1,000 the usual fee, capped at $0.50. A referral code takes 10% off."
            : "Under $5: $0.10 · $5–$47.50: 2% · $47.50–$190: $0.95 · $190 and up: 0.50%. A referral code takes 10% off."}
        </p>
      )}

      {/* The refusal shows even while the button is disabled — a dead button
          with no reason beside it is the worst state a ticket has. */}
      {blocked && value > 0 && (
        <p className="rounded-xl border border-down/40 bg-down/10 px-3 py-2 font-sans text-[11.5px] leading-relaxed text-champagne">
          {blocked}
        </p>
      )}

      {receipt && (
        <p
          className={`rounded-xl border px-3 py-2 font-sans text-[11.5px] leading-relaxed text-champagne ${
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

    </div>
  );
}
