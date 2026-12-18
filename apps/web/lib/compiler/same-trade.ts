import type { Amount, OrderSpec, Trigger } from "@cipher/shared";
import { resolveMarket } from "../market/markets.ts";

/**
 * Are two orders the same trade? Out of second-reader.ts (19 Dec 2026) because
 * the browser needs it too: choose.ts compares the model's order with the
 * grammar's, and second-reader.ts is server code that talks to the models.
 */

type Spec = Pick<OrderSpec, "entry" | "exits">;

const near = (a: number, b: number) => a === b || Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-6;

function sameAmount(a: Amount, b: Amount): boolean {
  if (a.kind !== b.kind) return false;
  /* "a third" is 33 to one reader and 33.33 to another, and the rest of two
     of them is 34 or 33.34. */
  if (a.kind === "percentOfPosition") return Math.abs(a.value - b.value) <= 0.7;
  return near(a.value, b.value);
}

function triggerValue(t: Trigger): number {
  const x = t as { value?: number; percent?: number; seconds?: number };
  return x.value ?? x.percent ?? x.seconds ?? NaN;
}

function sameTrigger(a: Trigger | null | undefined, b: Trigger | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.kind === b.kind && near(triggerValue(a), triggerValue(b));
}

function coin(token: string | null | undefined): string {
  const t = (token ?? "").toLowerCase();
  return resolveMarket(t)?.base?.toLowerCase() ?? t;
}

/**
 * One trade, one spelling. A sell of coins already held with a trigger is the
 * same order whether it is written as a resting sell or as an exit, and "all
 * of it" written as the exact number of coins held is 100%.
 */
export function canonical(spec: Spec, heldQty?: number): Spec {
  let entry = spec.entry ? { ...spec.entry } : null;
  let exits = spec.exits.map((x) => ({ ...x }));
  const all = (a: Amount): Amount =>
    a.kind === "tokens" && heldQty != null && heldQty > 0 && near(a.value, heldQty)
      ? { kind: "percentOfPosition", value: 100 }
      : a;
  if (entry?.side === "sell") entry.amount = all(entry.amount);
  exits = exits.map((x) => ({ ...x, amount: all(x.amount) }));
  if (entry && entry.side === "sell" && entry.trigger && entry.amount.kind === "percentOfPosition" && exits.length === 0) {
    exits = [{ id: "entry", trigger: entry.trigger, amount: entry.amount }];
    entry = null;
  }
  return { entry, exits };
}

/** True when both readers would place the same trade. */
export function sameTrade(a: Spec, b: Spec, heldQty?: number): boolean {
  const x = canonical(a, heldQty);
  const y = canonical(b, heldQty);
  if (!x.entry !== !y.entry) return false;
  if (x.entry && y.entry) {
    if (x.entry.side !== y.entry.side) return false;
    if (coin(x.entry.token) !== coin(y.entry.token)) return false;
    if (!sameAmount(x.entry.amount, y.entry.amount)) return false;
    if (!sameTrigger(x.entry.trigger, y.entry.trigger)) return false;
  }
  if (x.exits.length !== y.exits.length) return false;
  const left = [...y.exits];
  for (const e of x.exits) {
    const i = left.findIndex((h) => sameTrigger(e.trigger, h.trigger) && sameAmount(e.amount, h.amount));
    if (i === -1) return false;
    left.splice(i, 1);
  }
  return true;
}
