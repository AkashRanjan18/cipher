/**
 * A small sample through the REAL model, then every guard: what a signed-in
 * person gets. Slow on purpose: the free tier is shared with production.
 *
 *   node --env-file=.env.local --experimental-strip-types scripts/street/live-model.ts [--n 60] [--pace 12000]
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Compiled, Interval } from "@cipher/shared";
import { readTwice } from "../../lib/compiler/second-reader.ts";
import { SYSTEM, userTurn } from "../../lib/compiler/prompt.ts";
import { compile } from "../../lib/compiler/compile.ts";
import { choose, needsModel } from "../../lib/compiler/choose.ts";
import { sameTrade } from "../../lib/compiler/same-trade.ts";
import { read, show } from "./pipeline.ts";

const arg = (k: string, d: number) => { const i = process.argv.indexOf(`--${k}`); return i === -1 ? d : Number(process.argv[i + 1]); };
const ctx = { symbol: "SOL", label: "SOL", interval: "1h" as Interval, hasPosition: true, price: 100, heldQty: 1000 };
const traps = readFileSync(resolve(import.meta.dirname, "traps.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const orders = [
  "sell half at 2x", "buy $500 of SOL and stop it at −10%", "sell a third at 2×, stop the rest at −50%", "sell half at $120, stop the rest at -20%",
  "buy sol, sl $90", "buy $1,500 of sol at 95", "chuck fifty bucks at sol", "dump half my bag if it craps out to 80", "buy 1,5 sol", "grab me a cheeky $20 of sol",
  "sell a third at 2x, a third at 3x and the rest at 5x", "buy $50 of sol sl10 tp20%", "take profit at 3x", "buy $100 of sol and cut me if i'm wrong by 10%", "i want in on sol, 50 bucks",
];
const n = arg("n", 60);
const step = Math.max(1, Math.floor(traps.length / (n - orders.length)));
const list = [...orders.map((t) => ({ t, trap: false })), ...traps.filter((_, i) => i % step === 0).map((t) => ({ t, trap: true }))].slice(0, n);
let bad = 0, answeredBy = 0;
for (const { t, trap } of list) {
  const g = compile(t, ctx);
  let m: Compiled | null = null;
  if (needsModel(g)) {
    const o = await readTwice(SYSTEM, userTurn(t, ctx), ctx.heldQty);
    if (o.ok) { answeredBy++; m = { version: g.version, intent: o.compiled.intent, source: "model", warnings: [] } as Compiled; }
    await new Promise((r) => setTimeout(r, arg("pace", 12_000)));
  }
  const c = choose(g, m, t, ctx.price, ctx.label).intent;
  const said = c.kind === "order" ? show({ kind: "order", spec: c.spec }) : c.kind === "refusal" ? `refused: ${c.message}` : c.kind === "clarify" ? `asked: ${c.question} ${c.options.map((o) => `[${o.label}]`).join(" ")}` : c.kind;
  const raw = m?.intent.kind === "order" ? `model read ${show({ kind: "order", spec: m.intent.spec })}` : `model ${m ? m.intent.kind : "not asked or silent"}`;
  const alone = read(t, { label: "SOL", price: 100 });
  const differs = c.kind === "order" && alone.kind === "order" && !sameTrade(c.spec, alone.spec);
  const wrong = (trap && c.kind === "order") || differs;
  if (wrong) bad++;
  console.log(`${wrong ? "WRONG " : "      "}${trap ? "trap " : "order"} ${t}\n             ${said.slice(0, 200)}\n             (${raw})`);
}
console.log(`\n${list.length} sentences, the model answered ${answeredBy}, ${bad} wrong.`);
