/**
 * What happened to real resting orders while nobody was looking.
 *
 * Jupiter's keeper fires a stop with the tab closed; cipher learns about it
 * from the order's history (GET /orders/history), which lists events:
 * deposit, fill, withdrawal, cancelled, expired. This turns that history
 * into rows for live_order_events, bookings for live_positions, and the
 * notifications a person sees next time they look.
 *
 * EXACTLY ONCE is the database's job, not this file's: an event is booked
 * only if its (order, type, signature) row was newly inserted, so a sync
 * that runs twice, or in two tabs, books once.
 *
 * Pure. Field names are Jupiter's documented OrderHistoryItem (V2 beta,
 * read 3 Dec 2026), read defensively because the API is in beta.
 */

import { SOL_MINT } from "./plan.ts";

export interface JupEvent {
  type?: string;
  timestamp?: number;
  txSignature?: string;
  state?: string;
  mint?: string;
  amount?: string;
  outputMint?: string;
  outputAmount?: string;
  orderContext?: string;
}

export interface JupOrder {
  id?: string;
  orderType?: string;
  orderState?: string;
  inputMint?: string;
  outputMint?: string;
  initialInputAmount?: string;
  inputUsed?: string | null;
  outputAmount?: string | null;
  triggerCondition?: string;
  triggerPriceUsd?: number;
  events?: JupEvent[];
}

export interface OrderEvent {
  jupiterId: string;
  event: "fill" | "cancelled" | "expired";
  /** '' when Jupiter gives none (an expiry), so the unique key still holds. */
  signature: string;
  at: number;
  /** What a fill means for the position: which coin, which way, how much. */
  booking: { mint: string; side: "buy" | "sell"; coinQty: bigint; lamports: bigint } | null;
  /** take_profit | stop_loss | buy_below | buy_above, when Jupiter says. */
  context: string | null;
  inAmount: string | null;
  outAmount: string | null;
}

const digits = (v: unknown): bigint | null => (typeof v === "string" && /^\d+$/.test(v) ? BigInt(v) : null);

export function eventsOf(o: JupOrder): OrderEvent[] {
  if (typeof o.id !== "string") return [];
  const out: OrderEvent[] = [];
  const fills = (o.events ?? []).filter((e) => e.type === "fill" && e.state !== "failed" && e.state !== "pending");
  const totalOut = digits(o.outputAmount);
  const totalIn = digits(o.inputUsed);
  for (const e of o.events ?? []) {
    const at = typeof e.timestamp === "number" ? e.timestamp : Date.now();
    if (e.type === "fill") {
      if (e.state === "failed" || e.state === "pending") continue;
      const got = digits(e.outputAmount);
      /*
       * A fill event names what came OUT, not what went in. The input of
       * this fill is the order's input used, shared by this fill's share of
       * the output; one fill (the usual case) is all of it.
       */
      let used: bigint | null = null;
      if (fills.length === 1) used = totalIn;
      else if (got != null && totalIn != null && totalOut && totalOut > BigInt(0)) used = (totalIn * got) / totalOut;
      const outMint = e.outputMint ?? o.outputMint;
      let booking: OrderEvent["booking"] = null;
      if (got != null && used != null && o.inputMint && outMint) {
        if (o.inputMint === SOL_MINT && outMint !== SOL_MINT) booking = { mint: outMint, side: "buy", coinQty: got, lamports: used };
        else if (outMint === SOL_MINT && o.inputMint !== SOL_MINT) booking = { mint: o.inputMint, side: "sell", coinQty: used, lamports: got };
      }
      out.push({
        jupiterId: o.id,
        event: "fill",
        signature: e.txSignature ?? "",
        at,
        booking,
        context: e.orderContext ?? null,
        inAmount: used?.toString() ?? null,
        outAmount: got?.toString() ?? null,
      });
    } else if (e.type === "cancelled" || e.type === "expired") {
      out.push({ jupiterId: o.id, event: e.type, signature: e.txSignature ?? "", at, booking: null, context: null, inAmount: null, outAmount: null });
    }
  }
  return out;
}

/** The notification for an event, in the person's terms. */
export function noticeOf(e: OrderEvent, label: string, usd: number | null): { kind: string; title: string; body: string } {
  const worth = usd != null ? ` for about $${usd.toFixed(2)}` : "";
  if (e.event === "fill") {
    switch (e.context) {
      case "stop_loss":
        return { kind: "stop", title: `Stop loss fired on ${label}`, body: `Jupiter sold ${label}${worth}. The SOL is back in your wallet.` };
      case "take_profit":
        return { kind: "target", title: `Target hit on ${label}`, body: `Jupiter sold ${label}${worth}. The SOL is back in your wallet.` };
      case "buy_below":
      case "buy_above":
        return { kind: "limit", title: `Limit buy filled: ${label}`, body: `Jupiter bought ${label}${worth}.` };
      default:
        return e.booking?.side === "buy"
          ? { kind: "limit", title: `Order filled: bought ${label}`, body: `Jupiter bought ${label}${worth}.` }
          : { kind: "fill", title: `Order filled: sold ${label}`, body: `Jupiter sold ${label}${worth}.` };
    }
  }
  if (e.event === "expired") return { kind: "fill", title: `Order expired: ${label}`, body: "It never reached its price. Cancel it in your orders to get the coins back from your Jupiter vault." };
  return { kind: "fill", title: `Order cancelled: ${label}`, body: "The coins go back to your wallet." };
}
