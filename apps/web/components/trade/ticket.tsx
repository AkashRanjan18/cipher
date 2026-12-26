"use client";

import { useState, type ReactNode } from "react";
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
 * Presets since 23 Dec 2026 (the user's call): dollars on a buy — $10, $25,
 * $50, $100, so a buy is two taps — and shares of the holding on a sell,
 * 25%, 50%, 100%, where nobody thinks "$500 of my position", they think
 * "half". Max sits beside the balance on both.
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
  marketCap = null,
}: {
  price: number | undefined;
  /** The market's id — a mint on Solana, a Binance pair for a chart-only major. */
  symbol: string;
  /** The market the chart is showing. See tradable below. */
  market?: string;
  /** Resting book depth, for pricing this order's impact. Null when unknown. */
  depthUsd?: number | null;
  /** The cap the chart header shows, so an exit can be set as a market cap. */
  marketCap?: number | null;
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
   * 25 Dec 2026, the user's call: a take profit and a stop loss, each added
   * on its own and set as a percent or as the market cap it fires at, with
   * quick picks and a remove. The ladder is gone. A take profit sells the
   * whole buy, so with a stop beside it the pair is one OCO at Jupiter.
   * Removing one keeps its number, so adding it back restores it.
   */
  const [tp, setTp] = useState({ on: false, pct: "50" });
  const [sl, setSl] = useState({ on: false, pct: "15" });
  const [trailing, setTrailing] = useState(false);
  /* After an order goes in, the exits it carried are spent: off, not kept
     armed for the next order by accident. The numbers stay as typed. */
  const clearExits = () => {
    setTp((x) => ({ ...x, on: false }));
    setSl((x) => ({ ...x, on: false }));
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
        ...(tp.on ? [{ kind: "tp" as const, value: tp.pct, amount: "" }] : []),
        ...(sl.on ? [{ kind: (trailing ? "tsl" : "sl") as RowKind, value: sl.pct, amount: "" }] : []),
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
   * THE TICKET OF 23 DEC 2026, the user's call: the panel Claude designed from
   * apes', Axiom's and fomo's tickets, with rounder corners. Two taps buy: a
   * preset, then the button, which names the exact trade and so doubles as the
   * confirmation. Every number and every action is the same code as before;
   * only the screen changed.
   */
  const fmtLimit = (p: number) => String(Number(p.toPrecision(p >= 1 ? 6 : 4)));
  /* The price an exit fires at, from its percent off where the buy lands. */
  const exitPrice = (pct: string, kind: "tp" | "sl") => {
    const p = Number(pct);
    if (!entryRef || !Number.isFinite(p) || p <= 0) return 0;
    return kind === "tp" ? entryRef * (1 + p / 100) : entryRef * (1 - p / 100);
  };
  /* "$25", never "$25.00", on the button and the presets. */
  const dollars = (n: number) => (Number.isInteger(n) ? `$${n.toLocaleString("en-US")}` : money(n));

  /* What you hold of this coin, and how it has done: paper knows the cost,
     the wallet does not, so a live holding shows its value and no P&L. */
  const position = mint && !real ? positionOf(account, mint) : null;
  const holdingUsd = price && held > 0 ? held * price : 0;
  const pnl =
    position && position.qty > 0 && price ? position.qty * price - position.qty * position.costBasis : null;
  const pnlPct = pnl !== null && position && position.costBasis > 0 ? (pnl / (position.qty * position.costBasis)) * 100 : null;

  /* The wallet's whole balance on a live account; the paper cash otherwise. */
  const balanceLine = real
    ? live.sol == null || !live.solUsd
      ? "—"
      : `${money(live.sol * live.solUsd)} (${live.sol.toFixed(3)} SOL)`
    : hydrated
      ? money(account.usdc)
      : "—";


  /* Coins per dollar of price, from the cap the header shows: a target set as
     a market cap is that cap over this, and back. Null when the cap is unknown. */
  const capPerPrice = marketCap && price ? marketCap / price : null;
  /* Tokens the buy should deliver: at the limit when it rests, else the quote. */
  const tokensIn = buying
    ? resting && limitPrice > 0
      ? intoPool / limitPrice
      : (preview?.out ?? qty)
    : 0;
  const tpPx = exitPrice(tp.pct, "tp");
  const slPx = exitPrice(sl.pct, "sl");
  const tpWorth = tpPx > 0 && tokensIn > 0 ? tokensIn * tpPx : 0;
  const slWorth = slPx > 0 && tokensIn > 0 ? tokensIn * slPx : 0;
  /*
   * A live exit is a Jupiter Trigger order: no cipher fee, and a stop sells
   * through 20% slippage, so its proceeds are a range. A paper exit is
   * cipher's own engine, which charges the usual fee when it fires.
   */
  const tpNote = tpWorth > 0 ? `about ${money(tpWorth)}${real ? ", no Cipher fee" : " before fee"}` : "";
  const slNote =
    slWorth > 0
      ? trailing
        ? "follows the high"
        : real
          ? `${money(slWorth * 0.8)} to ${money(slWorth)} if it fills`
          : `about ${money(slWorth)} before fee`
      : "";

  /*
   * THE FEE, AS ITS BAND. "2%" where the band is a rate, "flat" where it is a
   * fixed charge, so a $1 fee on a $10 buy reads as what it is. A resting
   * live order goes to Jupiter Trigger and carries no cipher fee at all.
   */
  const feeBand = (() => {
    if (resting && real) return null;
    if (!(feeBase > 0)) return "";
    const n = feeBase;
    if (mint && MAJOR_MINTS.has(mint)) {
      if (n >= 1_000) return "0.05%";
      const regular = n < 5 ? 0.1 : n < 47.5 ? n * 0.02 : n < 190 ? 0.95 : n * 0.005;
      if (regular > 0.5) return "capped";
    }
    return n < 5 || (n >= 47.5 && n < 190) ? "flat" : n < 47.5 ? "2%" : "0.50%";
  })();
  const referred = (account.feeDiscount ?? 0) > 0;

  /* The guaranteed minimum: what the slippage limit lets the swap give at worst.
     Not shown once the user has been warned and accepted the pool's price. */
  const atLeast = !costly && !resting ? (buying ? tokensIn : (preview?.out ?? qty * (price ?? 0))) * (1 - slippageBps / 10_000) : null;
  const sellOut = !buying && price ? Math.max(0, (preview?.out ?? qty * price) - cipherFee) : 0;
  const saleProfit = !buying && position && position.qty > 0 && qty > 0 ? sellOut - qty * position.costBasis : null;

  const ready =
    tradable && !!price && !blocked && !exitProblem && value > 0 && !(limiting && limitPrice <= 0) && !sending;
  const label = !tradable
    ? `${market} is chart-only`
    : sending
      ? "Sending…"
      : value <= 0
        ? "Enter an amount"
        : limiting && limitPrice <= 0
          ? "Set a limit price"
          : resting
            ? `Place limit ${side} at ${usd(limitPrice)}`
            : sellAll && !buying
              ? `Sell all ${market}`
              : `${buying ? "Buy" : "Sell"} ${dollars(value)} of ${market}`;

  /* An exit typed as a market cap or price becomes the percent the rows speak. */
  const pctFromPrice = (px: number, kind: "tp" | "sl") => {
    if (!entryRef || !(px > 0)) return "";
    const p = ((px - entryRef) / entryRef) * 100;
    const v = kind === "tp" ? p : -p;
    return v > 0 ? String(Number(v.toFixed(2))) : "";
  };

  return (
    <section aria-label="Place an order" className="deck-ticket flex shrink-0 flex-col rounded-[18px] border border-line bg-panel p-4">
      {/* ---- the coin, and what you hold of it ---- */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold text-champagne">{market}</p>
          <p className="mt-0.5 text-[12px] text-ash">
            {holdingUsd > 0 ? (
              <>
                You hold <span className="text-accent">{money(holdingUsd)}</span>
              </>
            ) : (
              "You hold none"
            )}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[14px] font-semibold tabular-nums text-champagne">{price ? usd(price) : "—"}</p>
          {pnl !== null && (
            <p className={`mt-0.5 text-[12px] tabular-nums ${pnl >= 0 ? "text-up" : "text-down"}`}>
              {pnl >= 0 ? "+" : "−"}
              {money(pnl)}
              {pnlPct !== null ? ` (${pnl >= 0 ? "+" : "−"}${Math.abs(pnlPct).toFixed(1)}%)` : ""}
            </p>
          )}
        </div>
      </div>

      {/* ---- side, centred: one rounded switch, the chosen half lit ---- */}
      <div className="mt-4 grid grid-cols-2 rounded-full border border-line p-1">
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
            className={`min-h-[38px] rounded-full text-[15px] font-semibold capitalize transition-colors ${
              side === s
                ? s === "buy"
                  ? "bg-up/15 text-up"
                  : "bg-down/15 text-down"
                : "text-ash hover:text-champagne"
            }`}
          >
            {s}
          </button>
        ))}
      </div>
      {/* ---- order type, centred under it ---- */}
      <div role="tablist" className="mt-3 flex justify-center gap-6 text-[13px]">
        {(["market", "limit"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={orderType === t}
            onClick={() => {
              setReceipt(null);
              setOrderType(t);
              if (t === "market") setLimit("");
              if (t === "limit" && price) setLimit(fmtLimit(price));
            }}
            className={`border-b-2 pb-1 capitalize transition-colors ${
              orderType === t ? "border-champagne font-semibold text-champagne" : "border-transparent text-ash hover:text-champagne"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* ---- the amount ---- */}
      <div className="mt-4 flex items-baseline border-b border-line pb-2.5">
        <span className={`[font-family:var(--font-head)] text-[40px] font-medium leading-none ${value > 0 ? "text-champagne" : "text-mute"}`}>$</span>
        <input
          id="tk-amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => edit(e.target.value)}
          placeholder="0"
          aria-label={buying ? "Amount to spend in dollars" : "Amount to sell in dollars"}
          className="[font-family:var(--font-head)] min-w-0 flex-1 bg-transparent text-[40px] font-medium leading-none tabular-nums text-champagne placeholder:text-mute focus:outline-none"
        />
      </div>
      <div className="mt-2 flex items-center justify-between text-[12px] text-ash">
        <span className="tabular-nums">
          {buying ? `Balance ${balanceLine}` : `${compactWords(held)} ${market} to sell`}
        </span>
        <button
          onClick={useAvailable}
          disabled={available === null || available <= 0}
          className="font-semibold text-champagne disabled:text-mute"
        >
          Max
        </button>
      </div>
      <div className={`mt-3 grid gap-1.5 ${buying ? "grid-cols-4" : "grid-cols-3"}`}>
        {(buying ? [10, 25, 50, 100] : [25, 50, 100]).map((n) => {
          const on = buying
            ? value === n
            : n === 100
              ? sellAll
              : !!price && held > 0 && Math.abs(value - (held * fillPrice(price, "sell") * n) / 100) < 0.005;
          return (
            <button
              key={n}
              onClick={() => preset(n)}
              disabled={!buying && held <= 0}
              aria-pressed={on}
              className={`min-h-[38px] rounded-[10px] border text-[13px] font-medium tabular-nums transition-colors disabled:opacity-40 ${
                on ? "border-champagne/70 text-champagne" : "border-line text-ash hover:text-champagne"
              }`}
            >
              {buying ? dollars(n) : `${n}%`}
            </button>
          );
        })}
      </div>

      {/* ---- the price a limit waits for ---- */}
      {limiting && (
        <div className="mt-3 rounded-[12px] border border-line px-3.5 py-3">
          <div className="flex justify-between text-[12px] text-ash">
            <label htmlFor="tk-limit">{buying ? "Buy" : "Sell"} when price hits</label>
            {limitGapPct !== null && (
              <span className={`tabular-nums ${marketable ? "text-ash" : buying ? "text-up" : "text-down"}`}>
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
            className="mt-1.5 w-full bg-transparent text-[18px] font-semibold tabular-nums text-champagne placeholder:text-mute focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[0, 2, 5, 8, 15].map((d) => {
              const target = price ? price * (1 + ((buying ? -1 : 1) * d) / 100) : 0;
              const on = price ? Math.abs(limitPrice - target) / price < 0.0005 : false;
              return (
                <button
                  key={d}
                  onClick={() => price && setLimit(fmtLimit(target))}
                  className={`min-h-7 rounded-full border px-2.5 text-[12px] tabular-nums transition-colors ${
                    on ? "border-champagne/70 text-champagne" : "border-line text-ash hover:text-champagne"
                  }`}
                >
                  {d === 0 ? "Now" : `${buying ? "−" : "+"}${d}%`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ---- the exits: each added on its own, each its own card ---- */}
      {buying && (
        <div className="mt-4 border-t border-line pt-3">
          {(!tp.on || !sl.on) && (
            <div className="flex gap-1.5">
              {!tp.on && (
                <button
                  onClick={() => setTp((x) => ({ on: true, pct: x.pct || "50" }))}
                  className="min-h-[36px] flex-1 rounded-[12px] border border-dashed border-line text-[12.5px] text-ash transition-colors hover:border-up/60 hover:text-up"
                >
                  + Take profit
                </button>
              )}
              {!sl.on && (
                <button
                  onClick={() => setSl((x) => ({ on: true, pct: x.pct || "15" }))}
                  className="min-h-[36px] flex-1 rounded-[12px] border border-dashed border-line text-[12.5px] text-ash transition-colors hover:border-down/60 hover:text-down"
                >
                  + Stop loss
                </button>
              )}
            </div>
          )}
          {tp.on && (
            <ExitCard
              title="Take profit"
              note={tpNote}
              sign="+"
              pct={tp.pct}
              onPct={(pct) => setTp({ on: true, pct })}
              onRemove={() => setTp((x) => ({ ...x, on: false }))}
              at={tpPx}
              capPerPrice={capPerPrice}
              onAt={(px) => setTp({ on: true, pct: pctFromPrice(px, "tp") })}
              stops={[25, 50, 100, 200]}
            />
          )}
          {sl.on && (
            <ExitCard
              title={trailing ? "Trailing stop" : "Stop loss"}
              note={slNote}
              sign="−"
              pct={sl.pct}
              onPct={(pct) => setSl({ on: true, pct })}
              onRemove={() => {
                setSl((x) => ({ ...x, on: false }));
                setTrailing(false);
              }}
              at={trailing ? 0 : slPx}
              capPerPrice={trailing ? null : capPerPrice}
              onAt={(px) => setSl({ on: true, pct: pctFromPrice(px, "sl") })}
              stops={[10, 15, 25, 50]}
              trail={{ on: trailing, set: setTrailing }}
            />
          )}
          {(tp.on || sl.on) && (
            <>
              <p className="mt-3 text-[12px] leading-relaxed text-ash">
                {real ? (
                  <>
                    Real on-chain Jupiter Trigger orders, $10 minimum.{" "}
                    <b className="font-semibold text-champagne">Stop loss sells with 20% slippage:</b> it can fill up to
                    20% under your stop, or miss in a faster drop. No Cipher fee on exits; Jupiter takes its own. When
                    one exit fills, the other cancels. Your coins wait in Jupiter&apos;s vault until then.
                  </>
                ) : (
                  <>Paper exits: Cipher watches the price and sells when it crosses. Nothing touches the chain.</>
                )}
              </p>
              {exitProblem && <p className="mt-2 text-[12px] font-semibold text-down">{exitProblem}</p>}
              {!exitProblem && parsedExits.warning && (
                <p className="mt-2 text-[12px] font-semibold text-accent">{parsedExits.warning}</p>
              )}
            </>
          )}
        </div>
      )}

      {/* ---- what it costs and what you get ---- */}
      <dl className="relative mt-4 grid grid-cols-[auto_auto] justify-between gap-y-[7px] border-t border-line pt-3 text-[12.5px]">
        {buying ? (
          <>
            <dt className="text-[13.5px] text-champagne">You receive, est.</dt>
            <dd className="text-right text-[13.5px] font-semibold tabular-nums text-champagne">
              {price && value > 0 ? `${compactWords(tokensIn)} ${market}` : "—"}
            </dd>
          </>
        ) : (
          <>
            <dt className="text-[13.5px] text-champagne">You sell</dt>
            <dd className="text-right text-[13.5px] font-semibold tabular-nums text-champagne">
              {price && value > 0 ? `${compactWords(qty)} ${market}` : "—"}
            </dd>
          </>
        )}
        {atLeast !== null && value > 0 && price ? (
          <>
            <dt className="text-ash">At least</dt>
            <dd className="text-right tabular-nums text-champagne">
              {buying ? `${compactWords(atLeast)} ${market}` : money(Math.max(0, atLeast - cipherFee))}
            </dd>
          </>
        ) : null}
        <dt className="text-ash">Price impact</dt>
        <dd className="text-right tabular-nums text-champagne">
          {preview && !resting && value > 0 ? `${preview.costPct.toFixed(2)}%` : "—"}
        </dd>
        <dt className="text-ash">Cipher fee</dt>
        <dd className="text-right tabular-nums">
          <button
            type="button"
            onClick={() => setFeeInfo((o) => !o)}
            aria-expanded={feeInfo}
            title="How the fee is worked out"
            className="text-champagne"
          >
            {feeBand === null ? (
              "None on limit orders"
            ) : value > 0 && cipherFee > 0 ? (
              <>
                <span className="text-ash">
                  {feeBand}
                  {referred ? ", referred 10% off" : ""}{" "}
                </span>
                {money(cipherFee)}
              </>
            ) : (
              feeLine
            )}
          </button>
        </dd>
        {real && buying && !liveHolding && value > 0 && (
          <>
            <dt className="text-ash">Token account, first buy</dt>
            <dd className="text-right tabular-nums text-champagne">about 0.002 SOL</dd>
          </>
        )}
        <dt className="text-ash">Slippage limit</dt>
        <dd className="text-right tabular-nums text-champagne">
          {(slippageBps / 100).toFixed(1)}%{" "}
          <button
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            className="font-semibold underline underline-offset-2"
          >
            Change
          </button>
        </dd>
        {buying ? (
          <>
            <dt className="mt-1.5 text-[14px] font-semibold text-champagne">Total cost</dt>
            <dd className="mt-1.5 text-right text-[14px] font-semibold tabular-nums text-champagne">
              {value > 0 ? money(value) : "—"}
            </dd>
          </>
        ) : (
          <>
            <dt className="mt-1.5 text-[14px] font-semibold text-champagne">You receive, est.</dt>
            <dd className="mt-1.5 text-right text-[14px] font-semibold tabular-nums text-champagne">
              {value > 0 && price ? money(sellOut) : "—"}
            </dd>
            {saleProfit !== null && value > 0 && (
              <>
                <dt className="text-ash">Profit on this sale, after fees</dt>
                <dd className={`text-right tabular-nums ${saleProfit >= 0 ? "text-up" : "text-down"}`}>
                  {saleProfit >= 0 ? "+" : "−"}
                  {money(saleProfit)}
                </dd>
              </>
            )}
          </>
        )}

        {settingsOpen && (
          /* Opaque: a menu you can read the ticket through is not a menu. */
          <div className="absolute inset-x-0 bottom-full z-30 mb-1.5 rounded-[14px] border border-line bg-ink p-3 shadow-2xl">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] text-ash">Max slippage</span>
              <span className="text-[11px] tabular-nums text-champagne">{(slippageBps / 100).toFixed(2)}%</span>
            </div>
            <div className="mt-1.5 flex gap-1">
              {SLIPPAGE_PRESETS.map((bps) => (
                <button
                  key={bps}
                  onClick={() => setSlippageBps(bps)}
                  aria-pressed={slippageBps === bps}
                  className={`flex-1 rounded-[8px] border py-1 text-[11px] tabular-nums transition-colors ${
                    slippageBps === bps ? "border-champagne/70 text-champagne" : "border-line text-ash hover:text-champagne"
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
                className="mt-0.5 accent-[#21c95e]"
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
        <p className="mt-2 text-[12px] leading-relaxed text-ash">
          {mint && MAJOR_MINTS.has(mint)
            ? "SOL, BTC and ETH: 0.05% from $1,000; under $1,000 the usual fee, capped at $0.50. A referral code takes 10% off."
            : "Under $5: $0.10 · $5–$47.50: 2% · $47.50–$190: $0.95 · $190 and up: 0.50%. A referral code takes 10% off."}{" "}
          The fee comes out of the amount: {buying ? "the total is what you typed." : "it is taken from what you receive."}
          {account.feeDiscount ? " Your referral discount is applied." : ""}
        </p>
      )}

      {/* The pool's cost only when it is the user's call: an ordinary trade
          needs no line. */}
      {preview && costly && !resting && value > 0 && (
        <div className="mt-3 rounded-[12px] border border-down/40 bg-down/10 px-3 py-2 text-[12px] leading-relaxed text-champagne">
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
        disabled={!ready}
        onClick={() => void submit()}
        className={`mt-4 min-h-[50px] rounded-[12px] text-[15px] font-semibold transition-transform active:scale-[0.985] disabled:cursor-not-allowed ${
          ready
            ? `bg-champagne hover:bg-white ${buying ? "text-[#0b5a2c]" : "text-[#a3300f]"}`
            : "border border-line text-ash"
        }`}
      >
        {label}
      </button>
      <p className="mt-2.5 text-center text-[12px] text-ash">
        {real
          ? "Settles onchain · you get a transaction link"
          : "Paper money · nothing touches the chain"}
      </p>

      {/* A disabled button with no reason beside it is the worst state a
          ticket has. */}
      {blocked && value > 0 && (
        <p className="mt-2.5 rounded-[12px] border border-down/40 bg-down/10 px-3 py-2 text-[12px] leading-relaxed text-champagne">
          {blocked}
        </p>
      )}

      {receipt && (
        <p
          className={`mt-2.5 rounded-[12px] border px-3 py-2 text-[12px] leading-relaxed text-champagne ${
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

/**
 * One exit as a card, cipher's own layout (25 Dec 2026): a thin edge in the
 * exit's colour, the percent large on the left and the market cap it fires
 * at on the right — either one sets the other — and under them a rail of
 * four stops that fills up to the chosen one. The price stands in for the
 * cap when the cap is unknown.
 */
function ExitCard({
  title,
  note,
  sign,
  pct,
  onPct,
  onRemove,
  at,
  capPerPrice,
  onAt,
  stops,
  trail,
}: {
  title: string;
  note: string;
  sign: "+" | "−";
  pct: string;
  onPct: (v: string) => void;
  onRemove: () => void;
  /** The price it fires at; 0 when it has none to show (a trailing stop). */
  at: number;
  /** Market cap over price; null shows and takes a price instead. */
  capPerPrice: number | null;
  /** A typed market cap or price, handed back as the price it means. */
  onAt: (price: number) => void;
  stops: number[];
  trail?: { on: boolean; set: (v: boolean) => void };
}) {
  /* What is being typed in the cap box, kept as typed until it loses focus,
     so the box does not reformat under the cursor. */
  const [draft, setDraft] = useState<string | null>(null);
  /* Compact at rest ("249.7M"), whole while editing, so the box never clips. */
  const raw = at > 0 ? (capPerPrice ? String(Math.round(at * capPerPrice)) : String(Number(at.toPrecision(6)))) : "";
  const shown = at > 0 && capPerPrice ? compactWords(at * capPerPrice) : raw;
  const up = sign === "+";
  /* How far along the rail the percent sits, stop to stop. */
  const v = Number(pct) || 0;
  const fill = (() => {
    if (v <= stops[0]) return 0;
    for (let i = 0; i < stops.length - 1; i++) {
      if (v <= stops[i + 1]) return (i + (v - stops[i]) / (stops[i + 1] - stops[i])) / (stops.length - 1);
    }
    return 1;
  })();
  return (
    <div className={`relative mt-2 overflow-hidden rounded-[14px] border border-line bg-ink/40 py-3 pl-4 pr-3`}>
      <span className={`absolute inset-y-3 left-0 w-[3px] rounded-r-full ${up ? "bg-up" : "bg-down"}`} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-champagne">{title}</span>
        <div className="flex items-center gap-2.5">
          {trail && (
            <button
              onClick={() => trail.set(!trail.on)}
              aria-pressed={trail.on}
              className={`rounded-full border px-2 py-px text-[11px] transition-colors ${
                trail.on ? "border-champagne/70 text-champagne" : "border-line text-ash hover:text-champagne"
              }`}
            >
              Trail
            </button>
          )}
          <button
            onClick={onRemove}
            aria-label={`Remove ${title.toLowerCase()}`}
            className="text-[15px] leading-none text-ash transition-colors hover:text-champagne"
          >
            ×
          </button>
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <label className="flex items-baseline">
          <span className={`[font-family:var(--font-head)] text-[17px] font-semibold leading-none ${up ? "text-up" : "text-down"}`}>{sign}</span>
          <input
            value={pct}
            onChange={(e) => onPct(e.target.value.replace(/[^\d.]/g, ""))}
            inputMode="decimal"
            placeholder="0"
            aria-label={`${title} percent`}
            style={{ width: `${Math.max(1, pct.length) + 0.1}ch` }}
            className="[font-family:var(--font-head)] bg-transparent text-[17px] font-semibold leading-none tabular-nums text-champagne placeholder:text-mute focus:outline-none"
          />
          <span className="[font-family:var(--font-head)] text-[17px] font-semibold text-ash">%</span>
        </label>
        <label className="flex min-w-0 flex-col items-center">
          <span className="text-[10.5px] text-ash">{capPerPrice ? "Fires at market cap" : "Fires at price"}</span>
          <span className="mt-0.5 flex items-baseline justify-center border-b border-dashed border-line">
            <span className="[font-family:var(--font-head)] text-[17px] font-semibold text-ash">$</span>
            <input
              value={draft ?? shown}
              onFocus={() => setDraft(raw)}
              onBlur={() => setDraft(null)}
              onChange={(e) => {
                const t = e.target.value.replace(/[^\d.]/g, "");
                setDraft(t);
                const n = Number(t);
                if (n > 0) onAt(capPerPrice ? n / capPerPrice : n);
              }}
              inputMode="decimal"
              placeholder="—"
              aria-label={`${title} ${capPerPrice ? "market cap" : "price"}`}
              className="[font-family:var(--font-head)] w-[84px] bg-transparent text-center text-[17px] font-semibold tabular-nums text-champagne placeholder:text-mute focus:outline-none"
            />
          </span>
        </label>
      </div>
      {/* The rail: four stops, filled up to the percent chosen. */}
      <div className="relative mx-4 mt-4 h-[3px] rounded-full bg-slate">
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${up ? "bg-up/70" : "bg-down/70"}`}
          style={{ width: `${fill * 100}%` }}
        />
        {stops.map((p, i) => {
          const hit = v >= p;
          return (
            <button
              key={p}
              onClick={() => onPct(String(p))}
              aria-label={`${sign}${p}%`}
              aria-pressed={v === p}
              className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors ${
                hit ? (up ? "border-up bg-up" : "border-down bg-down") : "border-line bg-panel hover:border-ash"
              }`}
              style={{ left: `${(i / (stops.length - 1)) * 100}%` }}
            />
          );
        })}
      </div>
      <div className="relative mx-4 mt-2 h-4 text-[11px] tabular-nums">
        {stops.map((p, i) => (
          <button
            key={p}
            onClick={() => onPct(String(p))}
            className={`absolute -translate-x-1/2 transition-colors ${v === p ? "font-semibold text-champagne" : "text-ash hover:text-champagne"}`}
            style={{ left: `${(i / (stops.length - 1)) * 100}%` }}
          >
            {sign}
            {p}%
          </button>
        ))}
      </div>
      {note && <p className="mt-2 text-[11.5px] tabular-nums text-ash">{note}</p>}
    </div>
  );
}
