/**
 * Real resting orders: what a sentence becomes on Jupiter's trigger service.
 *
 * WHY JUPITER HOLDS THESE AND NOT CIPHER. A stop loss has to fire while the
 * tab is closed, and with real money something has to sign at that moment.
 * cipher signing would need delegate authority over people's coins, with
 * every cap CLAUDE.md demands. That is weeks of the most dangerous code in
 * the product. Jupiter's Trigger V2 already does it: the coins go into the
 * person's own Jupiter vault when the order is placed, and Jupiter's keeper
 * sells them when the price crosses. cipher never holds or signs anything.
 *
 * What that costs, said plainly:
 *   - Jupiter takes no integrator fee on trigger orders, so cipher earns
 *     nothing on a stop or a limit. It still earns on the buy before it.
 *   - The coins are with Jupiter while the order waits, so the wallet shows
 *     less until the order fills or is cancelled.
 *   - Every order is $10 or more (Jupiter's floor).
 *   - A stop sells AT OR BELOW its price, through Jupiter's own slippage
 *     (20% by default on a stop). That matches the rulebook in CLAUDE.md:
 *     a stop exists to get out, even through a gap.
 * cipher: Jupiter Trigger V2 until cipher's own relayer and delegate
 * authority exist; then the paper engine's rules move on-chain and cipher
 * takes its fee on exits too.
 *
 * Pure. The route reads the wallet and the prices and hands them in; this
 * decides how much money each order holds, so it is the part with tests.
 */

import type { ExitRule, Trigger, Amount } from "@cipher/shared";
import { toBase, fromBase } from "../gate.ts";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
/** Jupiter refuses a deposit worth less. */
export const MIN_ORDER_USD = 10;
/** SOL kept back on a limit buy, for network fees and token accounts. */
export const SOL_RESERVE_LAMPORTS = BigInt(10_000_000);
/** Jupiter needs an expiry. A month, said in the receipt. */
export const EXPIRY_DAYS = 30;

export type Planned = {
  /** One line for the receipt: "stop at $0.0012 for 1,000 BONK". */
  says: string;
  inputMint: string;
  outputMint: string;
  /** Base units of the input that go into the vault. */
  inputAmount: bigint;
  /** What that is worth now, for the cap and the receipt. */
  usd: number;
  expiresAt: number;
} & (
  | { orderType: "single"; triggerMint: string; triggerCondition: "above" | "below"; triggerPriceUsd?: number; trailingBps?: number }
  | { orderType: "oco"; triggerMint: string; tpPriceUsd: number; slPriceUsd: number }
  | { orderType: "otoco"; triggerMint: string; triggerCondition: "below"; triggerPriceUsd: number; tpPriceUsd: number; slPriceUsd: number }
);

export interface PlanInput {
  /** A resting entry, or null when the sentence is only exits. */
  entry: { side: "buy" | "sell"; trigger: Trigger; amount: Amount } | null;
  exits: ExitRule[];
  mint: string;
  label: string;
  coinUsd: number;
  solUsd: number;
  coinDecimals: number;
  lamports: bigint;
  /** Coin base units in the wallet now. */
  held: bigint;
  /** The buy these exits ride on, when the sentence bought first. */
  fill: { price: number; qty: bigint } | null;
  capUsd: number;
  now: number;
}

type Plan = { orders: Planned[] } | { refusal: string };

const NOTHING = " Nothing was placed.";

export function price(p: number): string {
  if (p >= 1) return `$${p.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  return `$${Number(p.toPrecision(4))}`;
}

function qtyText(qty: bigint, decimals: number, label: string): string {
  return `${fromBase(qty, decimals).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${label}`;
}

type Leg =
  | { cond: "above" | "below"; at: number; qty: bigint }
  | { cond: "trail"; bps: number; qty: bigint };

/**
 * Where one exit fires, measured from `ref` (what was paid) for the relative
 * kinds and against the price NOW for an absolute one. CLAUDE.md's trap:
 * which side of the market a price is on is a fact about now, so an exit
 * that would fire the moment it is placed is refused, never sent.
 */
function leg(rule: ExitRule, ref: number | null, now: number, base: bigint, decimals: number, label: string): Leg | string {
  const t = rule.trigger;
  let cond: "above" | "below";
  let at: number;
  switch (t.kind) {
    case "priceAbsolute":
      at = t.value;
      cond = t.direction ?? (at > now ? "above" : "below");
      break;
    case "priceMultiple":
      if (ref == null) return `I don't know what you paid for ${label}, so "${t.value}x" has nothing to measure from. Say the price instead.`;
      at = ref * t.value;
      cond = t.value > 1 ? "above" : "below";
      break;
    case "drawdownFromEntry":
      if (ref == null) return `I don't know what you paid for ${label}, so "-${t.percent}%" has nothing to measure from. Say the price instead.`;
      at = ref * (1 - t.percent / 100);
      cond = "below";
      break;
    case "trailingStop": {
      const bps = Math.round(t.percent * 100);
      if (bps < 50 || bps > 9000) return "A trailing stop with real money has to trail by 0.5% to 90%.";
      const qty = amountOf(rule.amount, base, decimals, now);
      return typeof qty === "string" ? qty : { cond: "trail", bps, qty };
    }
    default:
      return "Exits on a time are not live with real money yet. Say a price.";
  }
  if (!(at > 0)) return "That price works out at zero or below.";
  if (cond === "above" && at <= now) return `${price(at)} is not above ${label}'s price now (${price(now)}), so it would sell at once.`;
  if (cond === "below" && at >= now) return `${price(at)} is not below ${label}'s price now (${price(now)}), so it would sell at once.`;
  const qty = amountOf(rule.amount, base, decimals, now);
  return typeof qty === "string" ? qty : { cond, at, qty };
}

function amountOf(a: Amount, base: bigint, decimals: number, coinUsd: number): bigint | string {
  if (!(a.value > 0)) return "That size is zero.";
  if (a.kind === "percentOfPosition") {
    if (a.value > 100) return "That is more than you hold.";
    return a.value >= 100 ? base : (base * BigInt(Math.round(a.value * 100))) / BigInt(10_000);
  }
  return toBase(a.kind === "tokens" ? a.value : a.value / coinUsd, decimals);
}

/** Within a millionth: "half" twice is the whole, whatever the rounding did. */
function same(a: bigint, b: bigint): boolean {
  const d = a > b ? a - b : b - a;
  return d * BigInt(1_000_000) <= (a > b ? a : b);
}

export function planTriggers(p: PlanInput): Plan {
  const { mint, label, coinUsd, solUsd, coinDecimals: dec, capUsd } = p;
  if (!(coinUsd > 0) || !(solUsd > 0)) return { refusal: `No live price for ${label} right now.${NOTHING}` };
  const expiresAt = p.now + EXPIRY_DAYS * 86_400_000;
  const check = (orders: Planned[]): Plan => {
    for (const o of orders) {
      if (o.usd < MIN_ORDER_USD) {
        return { refusal: `The ${o.says.split(" for ")[0]} would hold ${money(o.usd)}, and Jupiter takes resting orders from $${MIN_ORDER_USD}.${NOTHING}` };
      }
      if (o.usd > capUsd) return { refusal: `Real money is capped at $${capUsd} an order for now.${NOTHING}` };
    }
    return { orders };
  };

  /* ── a resting entry ── */
  if (p.entry) {
    const { side, trigger, amount } = p.entry;
    if (trigger.kind !== "priceAbsolute" && !(side === "sell" && trigger.kind === "trailingStop")) {
      return { refusal: `A resting order with real money needs a price.${NOTHING}` };
    }
    if (side === "buy") {
      const at = (trigger as { value: number }).value;
      if (!(at < coinUsd)) return { refusal: `A buy waits for the price to come DOWN to it, and ${price(at)} is not below ${label}'s ${price(coinUsd)}.${NOTHING}` };
      if (amount.kind === "percentOfPosition") return { refusal: `Say how much to buy in dollars.${NOTHING}` };
      const usd = amount.kind === "usd" ? amount.value : amount.value * at;
      const lamports = toBase(usd / solUsd, 9);
      if (lamports + SOL_RESERVE_LAMPORTS > p.lamports) {
        return { refusal: `That needs ${(usd / solUsd).toFixed(4)} SOL plus a little for fees, and your wallet holds ${fromBase(p.lamports, 9).toFixed(4)}.${NOTHING}` };
      }
      const says = `buy ${money(usd)} of ${label} at ${price(at)}`;
      if (p.exits.length === 0) {
        return check([{ says, inputMint: SOL_MINT, outputMint: mint, inputAmount: lamports, usd, expiresAt, orderType: "single", triggerMint: mint, triggerCondition: "below", triggerPriceUsd: at }]);
      }
      /* Exits on a limit buy: Jupiter's OTOCO, one target and one stop on
         everything it buys. Anything else waits until the buy has filled. */
      const legs = p.exits.map((r) => leg(r, at, at, BigInt(1), 0, label));
      const bad = legs.find((l) => typeof l === "string");
      if (bad) return { refusal: `${bad}${NOTHING}` };
      const ls = legs as Leg[];
      const tp = ls.find((l) => l.cond === "above") as { at: number } | undefined;
      const sl = ls.find((l) => l.cond === "below") as { at: number } | undefined;
      const whole = p.exits.every((r) => r.amount.kind === "percentOfPosition" && r.amount.value >= 100);
      if (ls.length !== 2 || !tp || !sl || !whole) {
        return { refusal: `With real money a limit buy can carry one target and one stop on all of it, or nothing. Place the buy, and set the rest once it fills.${NOTHING}` };
      }
      return check([{ says: `${says}, then sell all at ${price(tp.at)} or stop at ${price(sl.at)}`, inputMint: SOL_MINT, outputMint: mint, inputAmount: lamports, usd, expiresAt, orderType: "otoco", triggerMint: mint, triggerCondition: "below", triggerPriceUsd: at, tpPriceUsd: tp.at, slPriceUsd: sl.at }]);
    }
    /* A resting sell is an exit said as an entry: "sell 1000 bonk at $1". */
    if (p.exits.length > 0) return { refusal: `Say the sell and its exits as separate orders.${NOTHING}` };
    return planTriggers({ ...p, entry: null, exits: [{ id: "entry", trigger, amount }] });
  }

  /* ── exits, on what was just bought or on what is held ── */
  if (p.exits.length === 0) return { refusal: `Nothing to place.${NOTHING}` };
  const base = p.fill ? p.fill.qty : p.held;
  if (base <= BigInt(0)) return { refusal: `You hold no ${label} to set a stop or target on.${NOTHING}` };
  const legs: Leg[] = [];
  for (const r of p.exits) {
    const l = leg(r, p.fill ? p.fill.price : null, coinUsd, base, dec, label);
    if (typeof l === "string") return { refusal: `${l}${NOTHING}` };
    if (l.qty <= BigInt(0)) return { refusal: `That size is too small.${NOTHING}` };
    legs.push(l);
  }

  const single = (l: Leg): Planned => {
    const usd = fromBase(l.qty, dec) * coinUsd;
    const q = qtyText(l.qty, dec, label);
    const common = { inputMint: mint, outputMint: SOL_MINT, inputAmount: l.qty, usd, expiresAt, orderType: "single" as const, triggerMint: mint };
    if (l.cond === "trail") return { ...common, says: `trailing stop ${l.bps / 100}% off the high for ${q}`, triggerCondition: "below", trailingBps: l.bps };
    return { ...common, says: `${l.cond === "above" ? "target" : "stop"} at ${price(l.at)} for ${q}`, triggerCondition: l.cond, triggerPriceUsd: l.at };
  };

  /*
   * EVERY ORDER HOLDS ITS COINS, so a stop and a target on the same coins
   * must be ONE order: Jupiter's OCO, where one filling cancels the other.
   * A ladder under one stop ("half at 2x, rest at 3x, stop at -50%") becomes
   * one OCO per target, each with the stop on its own slice.
   */
  const stops = legs.filter((l) => l.cond === "below") as { cond: "below"; at: number; qty: bigint }[];
  const targets = legs.filter((l) => l.cond === "above") as { cond: "above"; at: number; qty: bigint }[];
  const trails = legs.filter((l) => l.cond === "trail");
  let orders: Planned[];
  if (stops.length === 1 && targets.length > 0 && trails.length === 0 && same(stops[0].qty, targets.reduce((s, t) => s + t.qty, BigInt(0)))) {
    const sl = stops[0].at;
    orders = targets.map((t) => ({
      says: `sell ${qtyText(t.qty, dec, label)} at ${price(t.at)} or stop at ${price(sl)}`,
      inputMint: mint,
      outputMint: SOL_MINT,
      inputAmount: t.qty,
      usd: fromBase(t.qty, dec) * coinUsd,
      expiresAt,
      orderType: "oco" as const,
      triggerMint: mint,
      tpPriceUsd: t.at,
      slPriceUsd: sl,
    }));
  } else {
    const total = legs.reduce((s, l) => s + l.qty, BigInt(0));
    if (total > base && !same(total, base)) {
      return {
        refusal:
          `Those orders add up to more ${label} than you hold. With real money each order holds its coins until it fires, ` +
          `so a stop and a target on the same coins have to be one pair: say one stop and targets that add up to it.${NOTHING}`,
      };
    }
    orders = legs.map(single);
  }
  /* Rounding can leave the last slice a hair over the balance. */
  const sum = orders.reduce((s, o) => s + o.inputAmount, BigInt(0));
  if (sum > base) orders[orders.length - 1].inputAmount -= sum - base;
  return check(orders);
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}
