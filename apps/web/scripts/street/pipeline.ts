/**
 * The reading path sana.tsx takes when the model cannot answer: grammar,
 * choose()'s guards, the coin check and validate.ts. Shared by the probes and
 * the generated exam (gen.ts), so both measure what a person would get.
 */
import type { Compiled, Interval, OrderSpec } from "@cipher/shared";
import { compile } from "../../lib/compiler/compile.ts";
import { choose } from "../../lib/compiler/choose.ts";
import { validateOrder, blocks } from "../../lib/compiler/validate.ts";
import { nameSides } from "../../lib/compiler/guards/sides.ts";
import { namesOpenCoin } from "../../lib/compiler/guards/open-coin.ts";
import { resolveMarket } from "../../lib/market/markets.ts";

export interface Screen { label: string; price: number; held?: boolean }
export type Outcome =
  | { kind: "order"; spec: OrderSpec }
  | { kind: "refused" | "asked" | "other"; why: string; compiled: Compiled };

export function read(text: string, s: Screen): Outcome {
  const held = s.held ?? true;
  const ctx = { symbol: s.label, label: s.label, interval: "1h" as Interval, hasPosition: held, price: s.price, heldQty: held ? 1e9 : 0 };
  const g = compile(text, ctx);
  const c = choose(g, null, text, s.price, s.label);
  const i = c.intent;
  if (i.kind === "refusal") return { kind: "refused", why: i.message, compiled: c };
  if (i.kind === "clarify") return { kind: "asked", why: i.question, compiled: c };
  if (i.kind !== "order") return { kind: "other", why: i.kind, compiled: c };
  const spec = nameSides(text, i.spec);
  if (spec.entry && !namesOpenCoin(spec.entry.token, s.label, resolveMarket(s.label)?.name)) {
    const named = resolveMarket(spec.entry.token);
    if (!named || named.base.toUpperCase() !== s.label.toUpperCase()) {
      return { kind: "refused", why: `coin "${spec.entry.token}"`, compiled: c };
    }
  }
  const p = validateOrder(spec, { cashUsd: 1e12, position: held ? 1e9 : 0, price: s.price });
  if (blocks(p)) return { kind: "refused", why: p.filter((x) => x.severity === "error").map((x) => x.message).join(" "), compiled: c };
  return { kind: "order", spec };
}

/** One line per order, for reading by eye. */
export function show(o: Outcome): string {
  if (o.kind !== "order") return `${o.kind}: ${o.why}`;
  const a = (x: { kind: string; value: number }) => (x.kind === "usd" ? `$${x.value}` : x.kind === "tokens" ? `${x.value} coins` : `${x.value}%`);
  const t = (x: any) => (!x ? "NOW" : x.kind === "priceAbsolute" ? `@$${x.value}${x.direction ? `(${x.direction})` : ""}` : x.kind === "priceMultiple" ? `@${x.value}x` : x.kind === "drawdownFromEntry" ? `@-${x.percent}%` : x.kind === "trailingStop" ? `trail ${x.percent}%` : JSON.stringify(x));
  const e = o.spec.entry;
  return `ORDER ${e ? `${e.side} ${a(e.amount)} ${e.token} ${t(e.trigger)}` : "(held)"}${o.spec.exits.map((x) => ` | sell ${a(x.amount)} ${t(x.trigger)}`).join("")}`;
}
