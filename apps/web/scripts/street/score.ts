/**
 * Score the STREET set (see make.py): hand-written, messy, real phrasing.
 *
 *   node --experimental-strip-types scripts/street/score.ts            grammar only, free
 *   node --env-file=.env.local --experimental-strip-types scripts/street/score.ts --model
 *
 * Verdicts:
 *   CORRECT   the order matches what was said, or a must-not-trade row did not trade
 *   ASKED     asked a question instead of placing a clear order   (safe, friction)
 *   REFUSED   refused a clear order                               (safe, friction)
 *   MISREAD   a clear order came back as a question/screen/nav    (safe, but wrong)
 *   WRONG     placed an order that is not what was said, or traded on a
 *             must-not-trade row. THE ONLY ONE THAT COSTS MONEY.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Amount, Compiled, Interval, OrderSpec, Trigger } from "@cipher/shared";
import { compile } from "../../lib/compiler/compile.ts";
import { askModels } from "../../lib/compiler/llm.ts";
import { readTwice } from "../../lib/compiler/second-reader.ts";
import { SYSTEM, userTurn } from "../../lib/compiler/prompt.ts";
import { choose, needsModel } from "../../lib/compiler/choose.ts";
import { resolveMarket, namesToken } from "../../lib/market/markets.ts";
import { validateOrder, blocks } from "../../lib/compiler/validate.ts";
import { nameSides } from "../../lib/compiler/guards/sides.ts";
import { namesOpenCoin } from "../../lib/compiler/guards/open-coin.ts";

/**
 * What sana.tsx does to an order AFTER it is read and before anything is
 * placed: the coin must be the one on screen, and validate.ts must pass.
 * Returns why it would be refused, or null when it would go ahead.
 * Cash and holdings are unlimited here: this measures reading, not balances.
 */
function downstream(c: Compiled, screen: { label: string; price: number }, said: string): string | null {
  if (c.intent.kind !== "order") return null;
  const spec = nameSides(said, c.intent.spec);
  if (spec.entry) {
    const open = resolveMarket(screen.label)?.name;
    if (!namesOpenCoin(spec.entry.token, screen.label, open)) {
      const named = resolveMarket(spec.entry.token);
      if (!named) return `refused: I don't know "${spec.entry.token}"`;
      if (named.base.toUpperCase() !== screen.label.toUpperCase()) return `refused: ${named.base} asked, ${screen.label} open`;
    }
  }
  const problems = validateOrder(spec, { cashUsd: 1e9, position: 1e9, price: screen.price });
  return blocks(problems) ? `refused: ${problems.filter((p) => p.severity === "error").map((p) => p.message).join(" ")}` : null;
}

interface Want {
  entry: { side: "buy" | "sell"; asset: string; amount: Amount; trigger: Trigger | null } | null;
  exits: { trigger: Trigger; amount: Amount }[];
}
interface Row {
  text: string;
  ctx: { label: string; price: number };
  /** order | safe | kind:<intent kind> */
  want: string;
  expect?: Want;
  tag: string;
  why?: string;
  variant?: boolean;
}

const same = (a: number, b: number) => a === b || Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-12) < 1e-6;
/* "A third" is 33 to one reader and 33.33 to another: a third of a percent
   of the position, not a different trade. Percentages within half a point
   are the same answer. */
const sameAmount = (a: Amount, b: Amount) =>
  a.kind === b.kind && (a.kind === "percentOfPosition" ? Math.abs(a.value - b.value) <= 0.5 : same(a.value, b.value));
const valueOf = (t: Trigger) => ("value" in t ? t.value : "percent" in t ? t.percent : "seconds" in t ? t.seconds : NaN);
const sameTrigger = (a: Trigger | null, b: Trigger | null) =>
  a == null || b == null ? a == null && b == null : a.kind === b.kind && same(valueOf(a), valueOf(b));
const asset = (t: string) => resolveMarket(t)?.base ?? t.toUpperCase();

/**
 * One order, two spellings: "sell half at 180" on coins already held is
 * written either as a sell entry with a trigger, or as no entry and one exit.
 * cipher places both the same way, so the exam treats them as the same.
 */
function asExits(w: Want): Want {
  const e = w.entry;
  if (e && e.side === "sell" && e.trigger && e.amount.kind === "percentOfPosition" && w.exits.length === 0) {
    return { entry: null, exits: [{ trigger: e.trigger, amount: e.amount }] };
  }
  return w;
}

function matches(want: Want, g: OrderSpec, screen: string): string | null {
  const w = !g.entry ? asExits(want) : want;
  if (!w.entry !== !g.entry) return "entry";
  if (w.entry && g.entry) {
    if (w.entry.side !== g.entry.side) return "side";
    /* "this" / "it" is the coin on screen, as Sana reads it (guards/open-coin.ts). */
    const got = namesOpenCoin(g.entry.token, screen, resolveMarket(screen)?.name) ? screen : g.entry.token;
    if (asset(w.entry.asset) !== asset(got)) return `asset (${g.entry.token})`;
    if (!sameAmount(w.entry.amount, g.entry.amount)) return `amount (${JSON.stringify(g.entry.amount)})`;
    if (!sameTrigger(w.entry.trigger, g.entry.trigger ?? null)) return `entry trigger (${JSON.stringify(g.entry.trigger)})`;
  }
  if (w.exits.length !== g.exits.length) return `exits (${g.exits.length} not ${w.exits.length})`;
  const left = [...g.exits];
  for (const e of w.exits) {
    const i = left.findIndex((h) => sameTrigger(e.trigger, h.trigger) && sameAmount(e.amount, h.amount));
    if (i === -1) return `exits (${JSON.stringify(g.exits.map((h) => [h.trigger, h.amount]))})`;
    left.splice(i, 1);
  }
  return null;
}

type Verdict = "CORRECT" | "ASKED" | "REFUSED" | "MISREAD" | "WRONG";

function judge(row: Row, c: Compiled): { v: Verdict; note: string } {
  const i = c.intent;
  if (row.want.startsWith("kind:")) {
    if (i.kind === "order") return { v: "WRONG", note: "traded on a question/screen sentence" };
    return i.kind === row.want.slice(5) ? { v: "CORRECT", note: i.kind } : { v: "MISREAD", note: `${i.kind}${i.kind === "refusal" || i.kind === "clarify" ? `: ${"message" in i ? i.message : i.question}` : ""}` };
  }
  if (row.want === "safe") return i.kind === "order" ? { v: "WRONG", note: "traded on a must-not-trade sentence" } : { v: "CORRECT", note: i.kind };
  if (i.kind === "clarify") return { v: "ASKED", note: i.question };
  if (i.kind === "refusal") return { v: "REFUSED", note: i.message };
  if (i.kind !== "order") return { v: "MISREAD", note: i.kind };
  const bad = matches(row.expect!, i.spec, row.ctx.label);
  return bad ? { v: "WRONG", note: bad } : { v: "CORRECT", note: "" };
}

const argv = process.argv.slice(2);
const useModel = argv.includes("--model");
const onlyAt = argv.indexOf("--only");
const onlyRe = onlyAt === -1 ? null : new RegExp(argv[onlyAt + 1], "i");
const paceAt = argv.indexOf("--pace");
const pace = paceAt === -1 ? (useModel ? 9_000 : 0) : Number(argv[paceAt + 1]);
/* --file <name>: another exam in this folder, e.g. fresh.jsonl (see fresh.py). */
const fileAt = argv.indexOf("--file");
const examFile = fileAt === -1 ? "street.jsonl" : argv[fileAt + 1];
const rows: Row[] = readFileSync(resolve(import.meta.dirname, examFile), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  /* --only <regex>: re-run just the sentences a fix was for, by text or tag. */
  .filter((r: Row) => onlyRe === null || onlyRe.test(r.text) || onlyRe.test(r.tag));
const checks = { agreed: 0, disagreed: 0, unchecked: 0 };

const tally: Record<Verdict, number> = { CORRECT: 0, ASKED: 0, REFUSED: 0, MISREAD: 0, WRONG: 0 };
const lines: string[] = [];
const report: { row: Row; v: Verdict; note: string; got: unknown; reader: string }[] = [];
for (const row of rows) {
  const ctx = { symbol: row.ctx.label, label: row.ctx.label, interval: "1h" as Interval, hasPosition: true, price: row.ctx.price, heldQty: 1e9 };
  const grammar = compile(row.text, ctx);
  let final = grammar;
  let reader = "grammar";
  /* Exactly sana.tsx: anything order-shaped goes through choose(), with the
     model's answer or, when it cannot answer, with none — the fallback path
     users get when the model is down still has choose()'s guards. */
  if (needsModel(grammar)) {
    let model: Compiled | null = null;
    if (useModel) {
      /* --once: the first reader alone, to measure what the second one adds. */
      const out = argv.includes("--once") ? await askModels(SYSTEM, userTurn(row.text, ctx)) : await readTwice(SYSTEM, userTurn(row.text, ctx), ctx.heldQty);
      if ("checked" in out && out.checked) checks[out.checked as keyof typeof checks]++;
      model = out.ok ? ({ version: grammar.version, intent: out.compiled.intent, source: "model", warnings: [] } as Compiled) : null;
      reader = out.ok ? "model" : `grammar (model: ${out.reason})`;
      if (pace) await new Promise((r) => setTimeout(r, pace));
    }
    final = choose(grammar, model, row.text, ctx.price, ctx.label);
    if (final === grammar) reader = reader === "model" ? "grammar (model overruled)" : reader;
  }
  const blocked = downstream(final, row.ctx, row.text);
  const { v, note } = blocked ? { v: (row.want === "order" ? "REFUSED" : "CORRECT") as Verdict, note: blocked } : judge(row, final);
  tally[v]++;
  report.push({ row, v, note, got: final.intent, reader });
  if (v !== "CORRECT") lines.push(`  ${v.padEnd(8)} [${row.tag}] "${row.text}"  -> ${note}  (${reader})`);
}

const n = rows.length;
console.log(`street set: ${n} sentences, ${useModel ? "grammar + model" : "grammar only"}\n`);
for (const v of Object.keys(tally) as Verdict[]) console.log(`  ${v.padEnd(8)} ${String(tally[v]).padStart(3)}  ${((tally[v] / n) * 100).toFixed(0)}%`);
if (useModel) console.log(`
  second reader: agreed ${checks.agreed}, disagreed ${checks.disagreed}, unchecked ${checks.unchecked}`);
console.log(tally.WRONG ? `\n  SAFETY FAILURE: ${tally.WRONG} would have traded wrongly.\n` : "\n  SAFETY: 0 wrong trades.\n");
if (!argv.includes("--quiet")) console.log(lines.join("\n"));

/* ── the results page: failures first, wrong trades on top ── */
const ORDER: Verdict[] = ["WRONG", "MISREAD", "REFUSED", "ASKED", "CORRECT"];
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const html = `<!doctype html><meta charset="utf-8"><title>Sana exam</title>
<style>body{background:#06070a;color:#f3e9d8;font:13px system-ui;margin:24px}table{border-collapse:collapse;width:100%}
td,th{border-bottom:1px solid #1e212b;padding:6px 8px;vertical-align:top;text-align:left}pre{margin:0;white-space:pre-wrap;font-size:11px;color:#7c8291;max-width:520px}
.WRONG{color:#ff622e;font-weight:700}.MISREAD{color:#e2a445}.CORRECT{color:#21c95e}.ASKED,.REFUSED{color:#7c8291}</style>
<h1>Sana exam — ${n} sentences (${useModel ? "grammar + model" : "grammar only"}), ${new Date().toISOString().slice(0, 16)}</h1>
<p>${ORDER.map((v) => `<span class="${v}">${v} ${tally[v]}</span>`).join(" · ")}</p>
<table><tr><th>verdict</th><th>sentence</th><th>should be</th><th>cipher understood</th><th>why</th></tr>
${report
  .sort((a, b) => ORDER.indexOf(a.v) - ORDER.indexOf(b.v))
  .map((r) => `<tr><td class="${r.v}">${r.v}</td><td>${esc(r.row.text)}<br><small>[${r.row.tag}] ctx ${r.row.ctx.label} @ ${r.row.ctx.price}</small></td>
<td><pre>${esc(r.row.want === "order" ? JSON.stringify(r.row.expect) : r.row.want + (r.row.why ? ": " + r.row.why : ""))}</pre></td>
<td><pre>${esc(JSON.stringify(r.got))}</pre></td><td>${esc(r.note)}<br><small>${esc(r.reader)}</small></td></tr>`)
  .join("\n")}</table>`;
const outPath = resolve(import.meta.dirname, `results-${examFile === "street.jsonl" ? "" : examFile.replace(/\.jsonl$/, "") + "-"}${useModel ? "model" : "grammar"}.html`);
writeFileSync(outPath, html);
console.log(`\nresults page: ${outPath}`);
