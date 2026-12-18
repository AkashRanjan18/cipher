import type { OrderSpec } from "@cipher/shared";

/**
 * Words that asked for something the spec does not contain.
 *
 * THE RULE THIS ENFORCES IS ALREADY WRITTEN DOWN, in grammar.ts, above
 * `parseMultiple`: *"The grammar parses. validate.ts judges. Swallowing an
 * instruction is the one thing neither of them is allowed to do."* Nothing
 * enforced it, and the grammar broke it in five separate places at once — a
 * priority fee that armed at ordinary speed, a Jito tip that vanished, a
 * ladder that kept its first rung and dropped the second, "5x leverage" that
 * became a spot buy, "short" that became a token called short.
 *
 * Each of those was found by typing a sentence and reading the output. That
 * does not scale and it does not survive the next feature, because the failure
 * is SILENT: the parse succeeds, the readback is internally consistent, and
 * the only evidence that anything went wrong is a word in the original
 * sentence that nothing acted on.
 *
 * So this checks the sentence against the spec rather than the parser against
 * itself. If the user wrote a word that names a capability, the spec has to
 * show that capability set. When it does not, the readback says so — out
 * loud, on the card, before anything is approved.
 *
 * IT WARNS, IT DOES NOT REFUSE. Per CLAUDE.md the three outcomes are fixed:
 * an ERROR refuses, a WARNING proceeds and says so, an AMBIGUITY asks. A
 * dropped modifier is a warning — "buy $500 of bonk with a 0.001 SOL tip"
 * with the tip lost is still a buy the user wants, and refusing it entirely
 * would be worse than telling them the tip did not take.
 */

interface Check {
  /** Present in the sentence. */
  asked: RegExp;
  /** True when the spec actually carries it. */
  honoured: (s: OrderSpec) => boolean;
  /** What the readback says. Written to be read by someone mid-trade. */
  say: string;
}

const CHECKS: Check[] = [
  {
    asked: /\b(tip|tipping)\b/,
    honoured: (s) => s.entry?.tipSol != null,
    say: "I didn't catch the tip size — this goes in with the default tip.",
  },
  {
    asked: /\b(priority|turbo|urgent)\b/,
    honoured: (s) => (s.entry?.priority ?? "normal") !== "normal",
    say: "I didn't catch the priority — this goes in at normal speed.",
  },
  {
    asked: /\bslippage\b/,
    honoured: (s) => s.entry != null && s.entry.slippageBps !== 300,
    say: "I didn't catch the slippage — this goes in at the default 3%.",
  },
  {
    asked: /\b(private|public)\s+(?:submission|mempool)\b/,
    honoured: (s) => s.entry != null,
    say: "I didn't catch how you wanted it submitted — this goes private.",
  },
  {
    /*
     * A LADDER LOSING A RUNG. Counting the `Nx` and `at $N` phrases against
     * the exits is the only way to notice: two rungs and one exit looks
     * perfectly normal from inside the spec.
     */
    asked: /\d\s*x\b/,
    honoured: (s) => {
      const rungs = s.exits.filter((e) => e.trigger.kind === "priceMultiple").length;
      return rungs > 0;
    },
    say: "I read a multiple but placed no take-profit at it.",
  },
  {
    asked: /\b(stop|stop-?loss|sl)\b/,
    honoured: (s) =>
      s.exits.some(
        /* A stop at a PRICE counts too ("stop at $90", "stop loss to 80").
           Only percentages did, so a correctly parsed price stop raised a
           false "I didn't arm one" and the whole order was refused. */
        (e) =>
          e.trigger.kind === "drawdownFromEntry" ||
          e.trigger.kind === "trailingStop" ||
          e.trigger.kind === "priceAbsolute",
      ),
    say: "You asked for a stop and I didn't place one — say the level, like \"stop at -20%\".",
  },
  {
    asked: /\btrail(?:ing)?\b/,
    honoured: (s) => s.exits.some((e) => e.trigger.kind === "trailingStop"),
    say: "You asked for a trailing stop and I didn't place one — say how far, like \"trail 30%\".",
  },
];

/**
 * Count how many take-profit multiples the sentence names, so a two-rung
 * ladder that armed one rung is caught as well as one that armed none.
 */
/**
 * Things a sentence can ask for that cipher cannot do yet.
 *
 * Every one of these was being DROPPED: "buy $100 of sol tomorrow" bought
 * now, "sell 25% every time it goes up 10%" sold once, "sell at breakeven"
 * asked how much of a coin called "breakeven" to sell (found 14 Nov 2026).
 * An order that ignores half its sentence is a wrong order, so each of these
 * is refused by name, with the nearest thing that does work.
 *
 * Returns the sentence to say, or null when nothing unsupported was asked.
 */
export function unsupported(text: string, spec: OrderSpec | null): string | null {
  const t = text.toLowerCase();
  /* "bet against" is a short said in plain words; the model filled it as a
     spot trade (fresh exam, 15 Dec 2026). */
  if (/\b(short|shorting|leverage|leveraged|margin|perps?|futures)\b/.test(t) || /\b(bet|bets|betting|go|going|trade|trading)\s+against\b/.test(t)) {
    return "cipher is spot only — no shorting or leverage. I did nothing.";
  }
  if (
    /\b(every|each)\s+(time|day|hour|week|month|minute|morning|night|\d+)\b/.test(t) ||
    /\b(daily|weekly|hourly|monthly|recurring|repeatedly)\b/.test(t)
  ) {
    return 'I can\'t repeat an order yet, so I did nothing. Say it once, like "sell 25% at +10%".';
  }
  if (/\bbreak[\s-]?even\b/.test(t)) {
    return 'I can\'t do break-even yet, so I did nothing. Say the price, like "sell at $95".';
  }
  if (/\b(i|im|i'm|i am|we|we're)\s+(am\s+)?(up|down|lose|losing|lost|make|made)\b/.test(t)) {
    return 'I can\'t trigger on dollar profit or loss yet, so I did nothing. Say a price or a percentage, like "sell at +10%".';
  }
  const timed = spec?.exits.some((e) => e.trigger.kind === "duration" || e.trigger.kind === "timeAbsolute") ?? false;
  if (
    !timed &&
    (/\b(tomorrow|tonight|later|next\s+(week|month|hour|day)|at\s+\d{1,2}(:\d\d)?\s*(am|pm)|at\s+(noon|midnight))\b/.test(t) ||
      /\b(in|after)\s+(\d+|a|an|one|two|three|five|ten|half an)\s+(min|mins|minute|minutes|hour|hours|hr|hrs|day|days|week|weeks)\b/.test(t) ||
      /* "next monday", "on friday", "this weekend": dropped and bought now
         until the fresh exam, 15 Dec 2026. */
      /\b(on|next|this|by)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)\b/.test(t))
  ) {
    return 'I can\'t schedule an order by time yet, so I did nothing. I can place it now, or wait for a price — like "buy $100 of SOL at $95".';
  }
  return null;
}

function multiplesIn(text: string): number {
  return [...text.matchAll(/(\d[\d.]*)\s*x\b/g)].length;
}

export function unconsumed(text: string, spec: OrderSpec): string[] {
  const out: string[] = [];
  const t = text.toLowerCase();

  for (const c of CHECKS) {
    if (c.asked.test(t) && !c.honoured(spec)) out.push(c.say);
  }

  /* "A trailing stop" is one instruction, not two. Both checks fire on it and
     the specific message is the useful one, so the generic stop line goes. */
  if (/\btrail(?:ing)?\b/.test(t) && out.length > 1) {
    const generic = out.findIndex((w) => w.startsWith("You asked for a stop"));
    if (generic >= 0) out.splice(generic, 1);
  }

  /*
   * The rung count, separately, because "armed at least one" is not the same
   * claim as "armed all of them" and only the second is what the user asked
   * for. "Sell 25% at 2x and 25% at 5x" armed the 2x and dropped the 5x
   * without a word; from inside the spec that is a perfectly ordinary
   * one-step ladder.
   */
  const named = multiplesIn(t);
  const armed = spec.exits.filter((e) => e.trigger.kind === "priceMultiple").length;
  if (named > armed && armed > 0) {
    out.push(
      `You named ${named} take-profit levels and I placed ${armed}. Say them separately if that's wrong.`,
    );
  }

  return out;
}

/**
 * EVERY NUMBER THE PERSON SAID MUST BE IN THE ORDER. The gate before any
 * order executes, whichever reader produced it.
 *
 * Found live, 19 Sep 2026, reading with the model first: asked twice for the
 * same sentence, Groq once returned the buy with its stop and target, and
 * once returned the buy alone. It also turned "sell 30% of my sol at $95"
 * into a sell at market — dropping the one number that made it wait. A
 * dropped clause is a different trade, and it is invisible in the order
 * itself. It is not invisible against the sentence: every number said has
 * to land somewhere, as an amount, a price, a percentage or a multiple.
 *
 * `text` is the sentence AFTER normaliseSpeech, so "one twenty dollars" is
 * already "$120" and "negative ten percent" is "-10%".
 */
export function unplacedNumbers(text: string, spec: OrderSpec): string[] {
  const placed: number[] = [];
  /*
   * A SHARE OF THE POSITION ANSWERS ONLY FOR A NUMBER SAID AS A SHARE.
   * "buy $500 of sol when it drops to $100, target $200": the model dropped
   * the $100 limit and bought at once, and the target's implied "100% of the
   * position" was counted as the $100 that was said — so nothing looked
   * missing (fresh exam 2, 16 Dec 2026). A percentage nobody said ("all",
   * or nothing at all) can never stand in for a price somebody did.
   */
  const pctSaid: number[] = [];
  const share = (a: { kind: string; value: number }) => {
    if (a.kind === "percentOfPosition") pctSaid.push(a.value);
    else placed.push(a.value);
  };
  const e = spec.entry;
  if (e) {
    share(e.amount);
    /*
     * The DEFAULT slippage is 3%, so counting it unasked let it answer for any
     * 3 in the sentence: "buy $100 of sol, sell everything at 3x" came back
     * from the model with no target at all, and the 3 of "3x" was marked as
     * placed by a slippage nobody mentioned (street exam, 4 Dec 2026). Only
     * slippage that was said can account for a number.
     */
    if (/\bslippage\b|\bslip\b/.test(text)) placed.push(e.slippageBps / 100);
    if (e.tipSol != null) placed.push(e.tipSol);
    if (e.trigger && "value" in e.trigger) placed.push(e.trigger.value);
  }
  for (const x of spec.exits) {
    share(x.amount);
    const t = x.trigger as { value?: number; percent?: number; seconds?: number };
    for (const v of [t.value, t.percent]) if (typeof v === "number") placed.push(v);
    if (typeof t.seconds === "number") placed.push(t.seconds / 60, t.seconds / 3600, t.seconds / 86400);
    /* A multiple is also a percentage gain: "target +30%" is stored as 1.3x,
       and the 30 somebody said is exactly what the 1.3 means. Without this the
       guard found "30%" missing from an order that contained it and refused. */
    if (x.trigger.kind === "priceMultiple") placed.push((x.trigger.value - 1) * 100);
  }
  /* A share said as a WORD answers for no digits: "sell half at $0.88, stop the
     rest at back 50%" lost its stop, and the half stood in for the 50. */
  for (const m of text.matchAll(/\b(half|third|quarter)\b/g)) {
    const v = m[1] === "half" ? 50 : m[1] === "third" ? 33 : 25;
    const i = pctSaid.findIndex((p) => Math.abs(p - v) <= 1);
    if (i !== -1) pctSaid.splice(i, 1);
  }
  /* Numbers the compiler converted into something else, and said so. */
  for (const c of spec.conversions ?? []) placed.push(...c.said);
  const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 0.005);

  const out: string[] = [];
  /*
   * Two things that look like numbers and are not sizes (street exam, 4 Dec
   * 2026): a digit glued to letters is a label — "tp1 160, tp2 200" said
   * 1 and 2, and both were "unplaced" — and "k" means thousand only as a
   * word of its own: "500 dollar ka sol" (Hindi "of") read as $500k.
   */
  for (const m of text.matchAll(/(\$)?\s*(?<![a-z])(\d[\d,]*(?:\.\d+)?)\s*(?:([km])(?![a-z]))?\s*(%|x\b)?/g)) {
    let n = Number(m[2].replace(/,/g, ""));
    if (!Number.isFinite(n) || n === 0) continue;
    if (m[3] === "k") n *= 1_000;
    if (m[3] === "m") n *= 1_000_000;
    /*
     * EACH PLACED NUMBER ANSWERS FOR ONE SAID NUMBER. "buy $100 sol at 100"
     * says 100 twice — the size and the limit. A reading that kept only the
     * size and bought at the market had "100" in it, so the guard passed it
     * and the limit was dropped without a word (found 14 Nov 2026). A number
     * said twice has to be placed twice.
     */
    /* A number said with % may also be answered by a share of the position. */
    /* The share is tried first: "sell 10% at 10x" says ten twice, and the
       10% took the multiple's, leaving "10x" unplaced. */
    /* "-50%" and "at 50%" are levels. "sell half at $48, stop at back -50%"
       lost its stop, and the half answered for the 50 (19 Dec 2026). */
    const level = /(?:[-+]|\b(?:at|to|by|loss|sl|tp|target|stop))\s*$/.test(text.slice(0, (m.index ?? 0) + (m[0].length - m[0].trimStart().length)));
    const share = m[4] === "%" && !level ? pctSaid.findIndex((p) => close(p, n)) : -1;
    if (share !== -1) {
      pctSaid.splice(share, 1);
      continue;
    }
    const at = placed.findIndex((p) => close(p, n));
    if (at === -1) out.push(`${m[1] ?? ""}${m[2]}${m[3] ?? ""}${m[4] ?? ""}`);
    else placed.splice(at, 1);
  }
  return out;
}
