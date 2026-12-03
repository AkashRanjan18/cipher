/**
 * The server's half of a real resting order, one function per step.
 *
 * The route (app/api/live/trigger) decides WHO may call these; this decides
 * WHAT happens. The wallet address always comes from the route, which asks
 * Privy for it, never from the browser. Every number that sizes an order
 * (balances and prices) is read here too.
 *
 * The steps, in order, for one order:
 *
 *   challenge -> the wallet signs it -> verify     a Jupiter session (JWT)
 *   prepare                                        plan + a deposit per order
 *   the wallet signs each deposit -> create        the order goes live
 *
 * and to take one back: cancel -> the wallet signs -> confirmCancel.
 */

import type { ExitRule, Trigger, Amount } from "@cipher/shared";
import { holdings } from "../jupiter.ts";
import { fetchPrices } from "../../chain/prices.ts";
import { maxUsd } from "../gate.ts";
import { planTriggers, SOL_MINT, type Planned } from "./plan.ts";
import { jup, why } from "./jupiter.ts";

type Out = Record<string, unknown>;

export async function challenge(address: string): Promise<Out> {
  /* "transaction", not "message": the wallet signs a transaction that is
     never sent, with the same signer the swaps already use. */
  const a = await jup("POST", "/auth/challenge", { body: { walletPubkey: address, type: "transaction" } });
  if (a.status !== 200 || typeof a.body.transaction !== "string") {
    return { error: why(a, "Jupiter did not give a sign-in challenge") };
  }
  return { transaction: a.body.transaction };
}

export async function verify(address: string, signedTransaction: string): Promise<Out> {
  const a = await jup("POST", "/auth/verify", {
    body: { type: "transaction", walletPubkey: address, signedTransaction, authMode: "access_refresh" },
  });
  return session(a);
}

export async function refresh(refreshToken: string): Promise<Out> {
  return session(await jup("POST", "/auth/refresh", { body: { refreshToken } }));
}

function session(a: { status: number; body: Out }): Out {
  if (a.status !== 200 || typeof a.body.accessToken !== "string") {
    return { error: why(a, "Jupiter did not accept the signature") };
  }
  return { accessToken: a.body.accessToken, refreshToken: a.body.refreshToken, expiresAt: a.body.expiresAt };
}

export interface PrepareRequest {
  mint: string;
  label: string;
  entry: { side: "buy" | "sell"; trigger: Trigger; amount: Amount } | null;
  exits: ExitRule[];
  /** The buy these exits ride on: its price, and base units delivered. */
  fill: { price: number; qty: string } | null;
}

/**
 * Would these exits place, on a buy of `buy` at the price now? Asked BEFORE
 * a buy with a stop, so a stop that cannot be placed refuses the sentence
 * rather than leaving coins bought with no exit. Nothing is crafted.
 */
export async function check(address: string, req: { mint: string; label: string; exits: ExitRule[]; buy: Amount }): Promise<Out> {
  const [held, prices] = await Promise.all([holdings(address), fetchPrices([SOL_MINT, req.mint])]);
  const coin = prices.get(req.mint);
  const coinUsd = coin?.usd ?? 0;
  const dec = held.tokens[req.mint]?.decimals ?? coin?.decimals ?? 0;
  if (!(coinUsd > 0)) return { refusal: `No live price for ${req.label} right now.` };
  if (req.buy.kind === "percentOfPosition") return { refusal: "Say how much to buy in dollars." };
  const tokens = req.buy.kind === "tokens" ? req.buy.value : req.buy.value / coinUsd;
  const qty = BigInt(Math.floor(tokens * 10 ** dec));
  const plan = planTriggers({
    entry: null,
    exits: req.exits,
    mint: req.mint,
    label: req.label,
    coinUsd,
    solUsd: prices.get(SOL_MINT)?.usd ?? 0,
    coinDecimals: dec,
    lamports: BigInt(held.lamports),
    held: qty,
    fill: { price: coinUsd, qty },
    capUsd: maxUsd(),
    now: Date.now(),
  });
  return "refusal" in plan ? { refusal: plan.refusal.replace(/ Nothing was placed\.$/, "") } : { ok: true };
}

/** The order Jupiter is sent, less the deposit the wallet has to sign. */
export type OrderBody = Out;

export async function prepare(address: string, jwt: string, req: PrepareRequest): Promise<Out> {
  const [held, prices] = await Promise.all([holdings(address), fetchPrices([SOL_MINT, req.mint])]);
  const coin = prices.get(req.mint);
  const heldCoin = BigInt(held.tokens[req.mint]?.amount ?? "0");
  /* A fill the browser reports can never claim more than the wallet holds. */
  let fill: { price: number; qty: bigint } | null = null;
  if (req.fill) {
    const qty = BigInt(req.fill.qty);
    fill = { price: req.fill.price, qty: qty > heldCoin && heldCoin > BigInt(0) ? heldCoin : qty };
  }
  const plan = planTriggers({
    entry: req.entry,
    exits: req.exits,
    mint: req.mint,
    label: req.label,
    coinUsd: coin?.usd ?? 0,
    solUsd: prices.get(SOL_MINT)?.usd ?? 0,
    coinDecimals: held.tokens[req.mint]?.decimals ?? coin?.decimals ?? 0,
    lamports: BigInt(held.lamports),
    held: heldCoin,
    fill,
    capUsd: maxUsd(),
    now: Date.now(),
  });
  if ("refusal" in plan) return { refusal: plan.refusal };

  /* The vault is made on first use; asking twice is harmless. */
  const vault = await jup("GET", "/vault", { jwt });
  if (vault.status === 404) {
    const made = await jup("GET", "/vault/register", { jwt });
    if (made.status !== 200) return { error: why(made, "Jupiter could not open your order vault") };
  } else if (vault.status !== 200) {
    return { error: why(vault, "Jupiter did not answer") };
  }

  const orders: Out[] = [];
  for (const o of plan.orders) {
    const d = await jup("POST", "/deposit/craft", {
      jwt,
      body: {
        inputMint: o.inputMint,
        outputMint: o.outputMint,
        userAddress: address,
        amount: o.inputAmount.toString(),
        orderType: "price",
        orderSubType: o.orderType,
      },
    });
    if (d.status !== 200 || typeof d.body.transaction !== "string") {
      return { refusal: `Jupiter would not take the ${o.says}: ${why(d, "no deposit came back")}. Nothing was placed.` };
    }
    orders.push({ says: o.says, usd: o.usd, transaction: d.body.transaction, depositRequestId: d.body.requestId, order: bodyOf(o, address) });
  }
  return { orders };
}

function bodyOf(o: Planned, address: string): OrderBody {
  const base = {
    orderType: o.orderType,
    userPubkey: address,
    inputMint: o.inputMint,
    inputAmount: o.inputAmount.toString(),
    outputMint: o.outputMint,
    triggerMint: o.triggerMint,
    expiresAt: o.expiresAt,
  };
  if (o.orderType === "single") {
    return o.trailingBps != null
      ? { ...base, triggerCondition: o.triggerCondition, trailingBps: o.trailingBps }
      : { ...base, triggerCondition: o.triggerCondition, triggerPriceUsd: o.triggerPriceUsd };
  }
  if (o.orderType === "oco") return { ...base, tpPriceUsd: o.tpPriceUsd, slPriceUsd: o.slPriceUsd };
  return { ...base, triggerCondition: o.triggerCondition, triggerPriceUsd: o.triggerPriceUsd, tpPriceUsd: o.tpPriceUsd, slPriceUsd: o.slPriceUsd };
}

export async function create(address: string, jwt: string, order: OrderBody, depositRequestId: string, depositSignedTx: string): Promise<Out> {
  /* The wallet is the server's, whatever the browser sent back. */
  const body = { ...order, userPubkey: address, depositRequestId, depositSignedTx };
  const a = await jup("POST", "/orders/price", { jwt, body });
  if (a.status === 200 && typeof a.body.id === "string") return { id: a.body.id, txSignature: a.body.txSignature ?? null };
  const said = why(a, "the order was not accepted");
  /* Jupiter's own words: the deposit may still land, so this is not a no. */
  if (a.status >= 500 || /timed out|finali[sz]ed automatically/i.test(said)) return { unknown: said };
  return { error: said };
}

export async function list(jwt: string, state: "active" | "past"): Promise<Out> {
  const a = await jup("GET", `/orders/history?state=${state}&limit=50&sort=created_at&dir=desc`, { jwt });
  if (a.status !== 200) return { error: why(a, "Jupiter did not list your orders") };
  return { orders: Array.isArray(a.body.orders) ? a.body.orders : [] };
}

export async function cancel(jwt: string, id: string): Promise<Out> {
  const a = await jup("POST", `/orders/price/cancel/${encodeURIComponent(id)}`, { jwt });
  if (a.status !== 200 || typeof a.body.transaction !== "string") return { error: why(a, "Jupiter would not cancel it") };
  return { transaction: a.body.transaction, cancelRequestId: a.body.requestId };
}

export async function confirmCancel(jwt: string, id: string, signedTransaction: string, cancelRequestId: string): Promise<Out> {
  const a = await jup("POST", `/orders/price/confirm-cancel/${encodeURIComponent(id)}`, {
    jwt,
    body: { signedTransaction, cancelRequestId },
  });
  if (a.status !== 200) return { error: why(a, "the coins did not come back yet") };
  return { ok: true, ...a.body };
}

/**
 * Bring cipher's books up to date with what Jupiter did: every fill, cancel
 * and expiry not yet recorded is written once, fills are booked into the
 * position, and each becomes a notification. Runs whenever the person's tab
 * has a Jupiter session (the history needs it), so a stop that fired while
 * they were away is booked the next time they look.
 */
export async function sync(userId: string, address: string, jwt: string): Promise<Out> {
  const { eventsOf, noticeOf } = await import("./sync.ts");
  const { recordOrderEvent } = await import("../../db/live-order-events.ts");
  const { bookLiveFill } = await import("../../db/live-positions.ts");
  const { notify } = await import("../../db/notifications.ts");

  const orders: JupOrderLike[] = [];
  for (const state of ["past", "active"] as const) {
    const a = await jup("GET", `/orders/history?state=${state}&limit=100&sort=updated_at&dir=desc`, { jwt });
    if (a.status !== 200) return { error: why(a, "Jupiter did not list your orders") };
    if (Array.isArray(a.body.orders)) orders.push(...(a.body.orders as JupOrderLike[]));
  }
  const events = orders.flatMap((o) => eventsOf(o));
  if (events.length === 0) return { booked: 0, events: 0 };

  const mints = [...new Set(events.flatMap((e) => (e.booking ? [e.booking.mint] : [])))];
  const prices = await fetchPrices([SOL_MINT, ...mints]);
  const solUsd = prices.get(SOL_MINT)?.usd ?? 0;
  const names = await symbolsOf(mints);
  let booked = 0;
  let recorded = 0;
  for (const e of events) {
    /*
     * cipher: the dollars are SOL moved x SOL's price NOW, not at the fill.
     * Within a day that is a few percent on the cost basis; exact would read
     * the price at e.at from candles. The SOL amounts themselves are exact.
     */
    const usd = e.booking && solUsd > 0 ? (Number(e.booking.lamports) / 1e9) * solUsd : null;
    const fresh = await recordOrderEvent({
      jupiterId: e.jupiterId,
      userId,
      at: e.at,
      event: e.event,
      signature: e.signature,
      inAmount: e.inAmount,
      outAmount: e.outAmount,
      priceUsd: usd,
      detail: e.context,
    });
    if (!fresh) continue;
    recorded++;
    const label = e.booking ? (names.get(e.booking.mint) ?? `${e.booking.mint.slice(0, 4)}…`) : "your order";
    if (e.booking && usd != null) {
      await bookLiveFill({
        userId,
        wallet: address,
        mint: e.booking.mint,
        decimals: prices.get(e.booking.mint)?.decimals ?? 0,
        side: e.booking.side,
        qty: e.booking.coinQty,
        usd,
        feeUsd: 0,
        at: e.at,
      });
      booked++;
    }
    const n = noticeOf(e, label, usd);
    await notify({ userId, at: e.at, kind: n.kind, title: n.title, body: n.body, refKind: "live_order", refId: e.jupiterId });
  }
  return { booked, events: recorded };
}

type JupOrderLike = Parameters<typeof import("./sync.ts").eventsOf>[0];

async function symbolsOf(mints: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (mints.length === 0) return out;
  try {
    const res = await fetch(`https://datapi.jup.ag/v1/assets/search?query=${mints.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    for (const a of (await res.json()) as { id?: string; symbol?: string }[]) if (a.id && a.symbol) out.set(a.id, a.symbol);
  } catch {
    /* names are cosmetic */
  }
  return out;
}
