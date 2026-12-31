/**
 * One real-money order, from either front door: the prompt bar or the
 * ticket's buttons. CLAUDE.md: "a ticket and a sentence must never be two
 * different order systems that happen to agree".
 *
 *   now, no exits      a swap, signed by the person's own wallet
 *   now, with exits    the exits are checked first, then the swap, then
 *                      the exits are placed on exactly what it delivered
 *   resting / exits    placed with Jupiter, which holds the coins and fires
 *                      with the tab closed (lib/live/trigger/plan.ts)
 *
 * NOTHING IS DROPPED. A stop that cannot be placed refuses the sentence
 * before anything trades. The one split left is a buy that fills and whose
 * exits then fail to place, and that is said in capitals.
 */

import type { Amount, ExitRule, Trigger } from "@cipher/shared";
import { liveSwap } from "./client.ts";
import { placeResting, checkResting, type RestingOutcome } from "./trigger/client.ts";
import { money } from "../format.ts";
import { emitTraded } from "../social/traded.ts";

export interface LiveOrderRequest {
  mint: string;
  label: string;
  entry: {
    side: "buy" | "sell";
    trigger: Trigger | null;
    amount: Amount;
    slippageBps?: number;
    /* Said in the sentence; Jupiter sets both itself on a real swap. */
    priority?: "normal" | "high" | "turbo";
    tipSol?: number | null;
  } | null;
  exits: ExitRule[];
  said: string;
  /** Privy's token, and the wallet the server says is theirs. */
  token: string | null;
  wallet: string;
}

export interface LiveResult {
  ok: boolean;
  text: string;
}

function receipt(r: RestingOutcome, lead = ""): LiveResult {
  const lines: string[] = [];
  if (r.placed.length) {
    lines.push(`Placed with Jupiter: ${r.placed.join("; ")}. It fires with this tab closed; the coins wait in your Jupiter vault until then. Real money.`);
  }
  if (r.unknown.length) lines.push(`Sent, not yet confirmed: ${r.unknown.join("; ")}. Check your orders in a minute before placing it again.`);
  if (r.refusal) lines.push(r.refusal);
  return { ok: r.placed.length > 0 || r.unknown.length > 0 || lead.length > 0, text: [lead, ...lines].filter(Boolean).join(" ") };
}

export async function runLiveOrder(req: LiveOrderRequest): Promise<LiveResult> {
  const { mint, label, entry, exits, said, token, wallet } = req;

  if (!entry || entry.trigger) {
    if (!entry && exits.length === 0) return { ok: false, text: "Nothing to do." };
    return receipt(
      await placeResting(token, wallet, {
        mint,
        label,
        entry: entry && entry.trigger ? { side: entry.side, trigger: entry.trigger, amount: entry.amount } : null,
        exits,
        fill: null,
        said,
      }),
    );
  }
  if (entry.side === "sell" && exits.length > 0) {
    return { ok: false, text: "A sell with a stop or target after it has nothing left to protect. Say them as separate orders. Nothing was traded." };
  }
  if (exits.length > 0) {
    const dry = await checkResting(token, { mint, label, exits, buy: entry.amount });
    if (dry) return { ok: false, text: `${dry} Nothing was bought.` };
  }

  const r = await liveSwap({ mint, label, side: entry.side, amount: entry.amount, slippageBps: entry.slippageBps, said, token });
  if (r.kind !== "filled") return { ok: false, text: r.message };
  emitTraded({ mint, label, side: entry.side, usd: r.usd });
  /*
   * A WARNING, so it is done and then said (CLAUDE.md): Jupiter's /execute
   * picks the priority fee and sends with its own MEV protection, so a
   * named speed or tip is not what set this trade's fee.
   */
  const speed =
    (entry.priority && entry.priority !== "normal") || entry.tipSol != null
      ? ` Jupiter set the priority fee and MEV protection itself; the ${entry.tipSol != null ? "tip" : `"${entry.priority}" speed`} you named was not applied.`
      : "";
  const qty = r.outQty.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const fee = r.feeUsd > 0 ? ` Fee ${money(r.feeUsd)}.` : "";
  const done =
    entry.side === "buy"
      ? `Bought ${qty} ${label} for ${money(r.usd)} of SOL.${fee} Real money. solscan.io/tx/${r.signature}`
      : `Sold ${label} worth ${money(r.usd)} for ${qty} SOL.${fee} Real money. solscan.io/tx/${r.signature}`;
  if (exits.length === 0) return { ok: true, text: done + speed };

  const placed = await placeResting(token, wallet, {
    mint,
    label,
    entry: null,
    exits,
    fill: r.outQty > 0 ? { price: r.usd / r.outQty, qty: r.outBase } : null,
    said,
  });
  if (!placed.placed.length && !placed.unknown.length) {
    return { ok: false, text: `${done} BUT THE STOP AND TARGET WERE NOT PLACED: ${placed.refusal ?? "no answer"} You hold the coins with no exit set.` };
  }
  return receipt(placed, done + speed);
}
