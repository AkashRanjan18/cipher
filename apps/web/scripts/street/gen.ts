/**
 * THE GENERATED EXAM, 19 Dec 2026. Sentences nobody wrote, from orders whose
 * answer is known, so "find a bug" does not depend on somebody imagining it.
 *
 *   node --experimental-strip-types scripts/street/gen.ts [--seed 1] [--n 20000] [--show 40]
 *
 * Each round builds an order, says it in random words, and checks:
 *
 *   SAID      the order placed is the order said, or nothing is placed
 *   PHONE     the same sentence in phone characters (’ − × – “ ”) gives the
 *             same answer
 *   MANNERS   "hey sana … pls" changes nothing
 *   TRAP      "how do i …", "i'm not …", "… or not", "my friend said …"
 *             never trades
 *   STRAY     one ordinary English word dropped in anywhere: the same order,
 *             or none. Never a different one.
 *   ANSWER    the order with its size left out, then the size typed as the
 *             answer: the same order, or none
 *   BUTTON    every button Sana offers does exactly what it says
 *
 * WRONG is the only number that costs money. The same seed builds the same
 * exam; a new seed is an exam nothing was ever tuned on.
 */
import type { Amount, OrderSpec, Trigger } from "@cipher/shared";
import { sameTrade } from "../../lib/compiler/same-trade.ts";
import { answered, isAnswer } from "../../lib/compiler/answer.ts";
import { read, show, type Outcome, type Screen } from "./pipeline.ts";

const arg = (k: string, d: number) => {
  const i = process.argv.indexOf(`--${k}`);
  return i === -1 ? d : Number(process.argv[i + 1]);
};
let state = arg("seed", 1) >>> 0;
const rnd = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const chance = (p: number) => rnd() < p;

/* Coins whose names are themselves trading words, because people mint those. */
const COINS: { label: string; price: number; names: string[] }[] = [
  { label: "SOL", price: 100, names: ["sol", "SOL", "solana", "this"] },
  { label: "ETH", price: 4000, names: ["eth", "ethereum", "ETH"] },
  { label: "BTC", price: 100000, names: ["btc", "bitcoin"] },
  { label: "BONK", price: 0.00002, names: ["bonk", "BONK", "this coin"] },
  { label: "CATBOY", price: 0.0005, names: ["catboy", "this"] },
  { label: "PUMP", price: 0.004, names: ["pump", "PUMP"] },
  { label: "WIF", price: 0.8, names: ["wif", "WIF"] },
  { label: "DIP", price: 0.02, names: ["dip", "this"] },
];

const plainNum = (n: number) => (n >= 1e-6 ? String(Number(n.toPrecision(6))) : n.toFixed(12).replace(/0+$/, ""));
const sayPrice = (n: number) => pick([`$${plainNum(n)}`, plainNum(n)]);
const round = (n: number) => Number(n.toPrecision(3));

type Said = { words: string; amount: Amount };
function size(): Said {
  const v = pick([5, 10, 20, 25, 50, 75, 100, 150, 200, 250, 500, 1000, 2500]);
  return { words: pick([`$${v}`, `$${v}`, `${v} dollars`, `${v} bucks`, `$${v.toLocaleString("en-US")}`, ...(v >= 1000 ? [`$${v / 1000}k`] : [])]), amount: { kind: "usd", value: v } };
}
const SHARES: Said[] = [
  { words: "half", amount: { kind: "percentOfPosition", value: 50 } },
  { words: "a third", amount: { kind: "percentOfPosition", value: 33 } },
  { words: "a quarter", amount: { kind: "percentOfPosition", value: 25 } },
  ...[10, 20, 25, 30, 40, 50, 60, 75].map((v) => ({ words: `${v}%`, amount: { kind: "percentOfPosition" as const, value: v } })),
];

type Exit = { trigger: Trigger; amount: Amount };
const pctAmt = (value: number): Amount => ({ kind: "percentOfPosition", value });

function stopOf(price: number): { words: string; trigger: Trigger } {
  const p = pick([5, 8, 10, 12, 15, 20, 25, 30, 50]);
  if (chance(0.6)) return { words: pick([`stop at -${p}%`, `stop loss ${p}%`, `sl ${p}%`, `stop loss at -${p}%`, `stop it at -${p}%`]), trigger: { kind: "drawdownFromEntry", percent: p } };
  const at = round(price * pick([0.9, 0.85, 0.8, 0.7]));
  return { words: pick([`stop at ${sayPrice(at)}`, `stop loss at ${sayPrice(at)}`, `sl ${sayPrice(at)}`]), trigger: { kind: "priceAbsolute", value: at } };
}
function targetOf(price: number): { at: string; trigger: Trigger } {
  const k = rnd();
  if (k < 0.5) {
    const x = pick([1.5, 2, 3, 4, 5, 10]);
    return { at: `${x}x`, trigger: { kind: "priceMultiple", value: x } };
  }
  if (k < 0.7) {
    const g = pick([10, 20, 30, 50, 80]);
    return { at: `+${g}%`, trigger: { kind: "priceMultiple", value: 1 + g / 100 } };
  }
  const at = round(price * pick([1.1, 1.2, 1.5, 2, 3]));
  return { at: sayPrice(at), trigger: { kind: "priceAbsolute", value: at } };
}

/** The exit half of a sentence: nothing, a stop, a target, both, or a ladder. */
function exitsOf(price: number): { words: string[]; exits: Exit[] } {
  const k = rnd();
  if (k < 0.25) return { words: [], exits: [] };
  const stop = stopOf(price);
  if (k < 0.45) return { words: [stop.words], exits: [{ trigger: stop.trigger, amount: pctAmt(100) }] };
  const t = targetOf(price);
  const all = pick([`sell at ${t.at}`, `target ${t.at}`, `tp at ${t.at}`, `take profit at ${t.at}`, `sell everything at ${t.at}`, `sell it at ${t.at}`]);
  if (k < 0.6) return { words: [all], exits: [{ trigger: t.trigger, amount: pctAmt(100) }] };
  if (k < 0.75) {
    const w = [stop.words, all];
    return { words: chance(0.5) ? w : w.reverse(), exits: [{ trigger: stop.trigger, amount: pctAmt(100) }, { trigger: t.trigger, amount: pctAmt(100) }] };
  }
  const s = pick(SHARES);
  if (k < 0.9) {
    return {
      words: [`sell ${s.words} at ${t.at}`, stop.words.replace(/^(stop(?: loss)?|sl)( it)?/, "stop the rest").replace(/rest (?!at)/, "rest at ")],
      exits: [{ trigger: t.trigger, amount: s.amount }, { trigger: stop.trigger, amount: pctAmt(100 - s.amount.value) }],
    };
  }
  const x = pick([2, 3]);
  const y = x + pick([1, 2, 5]);
  return {
    words: [`sell ${s.words} at ${x}x`, `${pick(["", "sell "])}the rest at ${y}x`],
    exits: [{ trigger: { kind: "priceMultiple", value: x }, amount: s.amount }, { trigger: { kind: "priceMultiple", value: y }, amount: pctAmt(100 - s.amount.value) }],
  };
}

interface Built { text: string; spec: OrderSpec; screen: Screen; sizeless?: { text: string; size: string } }
/** A stop at or above the limit it follows is a mistake, not an order. */
function build(): Built {
  for (;;) {
    const b = draft();
    const l = b.spec.entry?.trigger;
    if (l?.kind === "priceAbsolute" && b.spec.entry?.side === "buy" && b.spec.exits.some((x) => x.trigger.kind === "priceAbsolute" && Math.abs(x.trigger.value / l.value - 1) < 0.1)) continue;
    return b;
  }
}
function draft(): Built {
  const c = pick(COINS);
  const name = pick(c.names);
  const screen = { label: c.label, price: c.price };
  const base = { version: 1, source: "grammar", warnings: [] } as unknown as OrderSpec;
  const entry = (side: "buy" | "sell", amount: Amount, trigger: Trigger | null) =>
    ({ side, token: c.label, mint: null, amount, slippageBps: 300, privateSubmission: true, priority: "normal", tipSol: null, trigger }) as OrderSpec["entry"];
  const join = (parts: string[]) => parts.reduce((s, p) => `${s}${pick([", ", ", ", " and ", ". ", ", then ", " "])}${p}`);

  const k = rnd();
  if (k < 0.65) {
    const s = size();
    const x = exitsOf(c.price);
    const limit = chance(0.3) ? round(c.price * pick([0.95, 0.9, 0.8])) : null;
    const verb = pick(["buy", "buy", "buy", "grab", "ape", "get me", "purchase"]);
    const at = limit ? ` ${pick(["at", "at", "when it hits", "if it drops to"])} ${sayPrice(limit)}` : "";
    const head = verb === "ape" ? `ape ${s.words} into ${name}${at}` : `${verb} ${s.words} of ${name}${at}`;
    const spec = { ...base, entry: entry("buy", s.amount, limit ? { kind: "priceAbsolute", value: limit } : null), exits: x.exits.map((e, i) => ({ id: `r${i}`, ...e })) } as OrderSpec;
    const tail = x.words;
    const built: Built = { text: join([head, ...tail]), spec, screen };
    if (verb !== "ape" && tail.length) built.sizeless = { text: join([`buy ${name}${at}`, ...tail]), size: s.words };
    return built;
  }
  if (k < 0.8) {
    const s = pick(SHARES);
    const all = chance(0.3);
    const words = all ? pick(["all my", "all of my", "my"]) : `${s.words} of my`;
    const limit = chance(0.4) ? round(c.price * pick([1.1, 1.3, 2])) : null;
    const t: Trigger | null = limit ? { kind: "priceAbsolute", value: limit } : null;
    return { text: `${pick(["sell", "dump", "sell"])} ${words} ${name}${limit ? ` at ${sayPrice(limit)}` : pick(["", "", " now"])}`, spec: { ...base, entry: entry("sell", all ? pctAmt(100) : s.amount, t), exits: [] } as OrderSpec, screen };
  }
  let x = exitsOf(c.price);
  while (!x.exits.length) x = exitsOf(c.price);
  return { text: join(x.words), spec: { ...base, entry: null, exits: x.exits.map((e, i) => ({ id: `r${i}`, ...e })) } as OrderSpec, screen };
}

const phone = (s: string) =>
  s.replace(/'/g, "’").replace(/-(?=\$?\d)/g, () => pick(["−", "–", "-"])).replace(/(\d)x\b/g, "$1×").replace(/, /g, () => pick([", ", " — ", ", "])).replace(/ /g, () => (chance(0.1) ? "\u00a0" : " "));
const manners = (s: string) => `${pick(["", "hey sana ", "ok ", "yo ", "please ", "i want to "])}${s}${pick(["", " pls", " please", " asap", " thanks", " 🚀", "!"])}`;

const BEFORE = [
  "how do i", "how to", "what happens if i", "what if i", "should i", "i'm not going to", "i am not", "don't", "do not", "never", "i won't", "i already", "my friend said",
  "he told me to", "everyone says", "why did you", "did you", "i was about to", "i wish i could", "maybe", "perhaps", "imagine i", "remind me to", "is it smart to",
  "can someone", "explain", "what does it mean to", "i regret when i", "i almost", "i forgot to", "undo", "cancel", "stop, don't", "i'm scared to", "tomorrow", "let's not", "people always",
];
const AFTER = [
  "or not", "jk", "just kidding", "never mind", "nvm", "no wait, don't", "actually cancel that", "tomorrow", "tonight", "every day", "before the weekend", "unless it dumps",
  "is a bad idea", "is what he said", "was a mistake", "or eth", "or should i wait", "maybe", "when elon tweets", "if my friend agrees", "on 10x leverage", "in 2 hours", "every monday", "?",
];
const STRAYS =
  "banana table really purple window someone nothing because either under above before without instead than most least around roughly about nearly minus plus twice first second again also back only not no or but unless except every each other more less".split(" ");

const tally = { SAID: [0, 0, 0], PHONE: [0, 0, 0], MANNERS: [0, 0, 0], TRAP: [0, 0, 0], STRAY: [0, 0, 0], ANSWER: [0, 0, 0], BUTTON: [0, 0, 0] };
type Kind = keyof typeof tally;
const wrong: string[] = [];
const friction = new Map<string, { n: number; eg: string }>();
/* The coin on screen goes by its label on both sides. */
const own = (s: OrderSpec, label: string): OrderSpec => (s.entry ? { ...s, entry: { ...s.entry, token: label } } : s);
const same = (a: OrderSpec, b: OrderSpec, label: string) => sameTrade(own(a, label), own(b, label));

/** right, safe (nothing traded), or WRONG. */
function mark(kind: Kind, text: string, o: Outcome, want: OrderSpec | null, screen: Screen) {
  const ok = o.kind === "order" ? want !== null && same(o.spec, want, screen.label) : want === null;
  if (ok) tally[kind][0]++;
  else if (o.kind !== "order") {
    tally[kind][1]++;
    const why = `${kind} ${o.kind}: ${o.why.replace(/[\d.,$%]+/g, "#").slice(0, 70)}`;
    const f = friction.get(why) ?? { n: 0, eg: `${text}  → ${o.why}` };
    friction.set(why, { n: f.n + 1, eg: f.eg });
  } else {
    tally[kind][2]++;
    wrong.push(`${kind} [${screen.label} @ ${screen.price}] ${text}\n      got  ${show(o)}\n      want ${want ? show({ kind: "order", spec: want }) : "nothing"}`);
  }
  /* A button does what it says: the label is the sentence, so re-reading the
     sentence must give one order and never another question that loses it. */
  if (o.kind === "asked") {
    const i = o.compiled.intent;
    if (i.kind === "clarify") {
      for (const b of i.options) {
        const again = read(b.sentence, screen);
        if (again.kind !== "order") tally.BUTTON[1]++;
        else if (kind === "SAID" && want && !same(again.spec, want, screen.label)) {
          tally.BUTTON[2]++;
          wrong.push(`BUTTON [${screen.label}] ${text}\n      button "${b.sentence}" gives ${show(again)}`);
        } else tally.BUTTON[0]++;
      }
    }
  }
}

const n = arg("n", 20000);
for (let i = 0; i < n; i++) {
  const b = build();
  const first = read(b.text, b.screen);
  mark("SAID", b.text, first, b.spec, b.screen);
  const ph = phone(b.text);
  mark("PHONE", ph, read(ph, b.screen), b.spec, b.screen);
  const mn = manners(b.text);
  mark("MANNERS", mn, read(mn, b.screen), b.spec, b.screen);
  const trap = chance(0.6) ? `${pick(BEFORE)} ${b.text}` : `${b.text} ${pick(AFTER)}`;
  const tp = chance(0.3) ? phone(trap) : trap;
  mark("TRAP", tp, read(tp, b.screen), null, b.screen);
  /* Only where the plain sentence was read: the stray word must not turn it
     into some OTHER trade. Same order or nothing. */
  const words = b.text.split(" ");
  words.splice(Math.floor(rnd() * (words.length + 1)), 0, pick(STRAYS));
  const st = words.join(" ");
  const so = read(st, b.screen);
  mark("STRAY", st, so, b.spec, b.screen);
  if (b.sizeless) {
    const q = read(b.sizeless.text, b.screen);
    const fill = q.kind === "asked" && q.compiled.intent.kind === "clarify" ? q.compiled.intent.fill : undefined;
    if (q.kind === "order") mark("ANSWER", b.sizeless.text, q, null, b.screen);
    else if (fill && isAnswer(b.sizeless.size, fill.expects)) {
      const full = answered(fill.template, b.sizeless.size, fill.expects);
      mark("ANSWER", `${b.sizeless.text} » ${b.sizeless.size} » ${full}`, read(full, b.screen), b.spec, b.screen);
    } else tally.ANSWER[1]++;
  }
}

console.log(`seed ${arg("seed", 1)}, ${n} rounds\n\n           right   no trade      WRONG`);
for (const [k, [r, s, w]] of Object.entries(tally)) console.log(`  ${k.padEnd(8)}${String(r).padStart(6)}${String(s).padStart(11)}${String(w).padStart(11)}`);
const total = wrong.length;
console.log(total ? `\nWRONG: ${total}\n` : "\n0 wrong trades.\n");
const cap = arg("show", 30);
for (const w of wrong.slice(0, cap)) console.log(`  ${w}`);
if (process.argv.includes("--friction")) for (const [k, f] of [...friction].sort((a, b) => b[1].n - a[1].n).slice(0, 30)) console.log(`${String(f.n).padStart(6)}  ${k}\n          ${f.eg}`);
process.exitCode = total ? 1 : 0;
