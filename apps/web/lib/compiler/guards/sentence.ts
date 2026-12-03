import type { Compiled, OrderSpec } from "@cipher/shared";

/**
 * SENTENCE GUARDS: rules about what the person SAID, checked after a reader
 * (model or grammar) has produced an order and before anything is placed.
 *
 * Why here and not in the readers: both readers can make each of these
 * mistakes, and a rule in code costs nothing, never has an off day, and
 * answers the same way every time. The street exam (scripts/street/) found
 * every one of them, 4 Dec 2026:
 *
 *   "do not sell my sol"                  -> sold
 *   "i sold my eth last week at 3800"     -> placed a sell at 3800
 *   "ape 100 into catboy"                 -> bought 100 coins (or $100?)
 *   "buy 50 sol worth"                    -> guessed a size
 *
 * Each guard answers in cipher's own voice: say exactly why nothing
 * happened, or ask the one question that settles it.
 */

const TRADE_VERB = /\b(buy|sell|ape|dump|close|exit|grab|get|scoop|snag|cop|load|put|throw|stop|take profit|trail|short|long)\b/;

/** "don't sell", "do not buy", "never sell my bonk". */
function negated(said: string): boolean {
  return /\b(don'?t|dont|do not|never|no need to)\b[^.,;!?]*\b(buy|sell|ape|dump|close|exit|stop|trail)\b/.test(said);
}

/**
 * "i sold my eth last week" tells cipher something; it asks for nothing.
 * Only when no OTHER trade verb follows: "i bought sol yesterday, sell half"
 * is a story and then an instruction, and the instruction stands.
 */
function narration(said: string): boolean {
  const m = said.match(/\bi\s+(just\s+|already\s+)?(bought|sold|aped|dumped|closed|got)\b/);
  if (!m) return false;
  const after = said.slice((m.index ?? 0) + m[0].length);
  return !TRADE_VERB.test(after);
}

/** "should i buy?", "is now a good time to sell", "do you think bonk pumps". */
function advice(said: string): boolean {
  return /\b(should i|shall i|is (it|now|this) a good (time|idea)|do you think|will (it|this|sol|eth|btc) (go|pump|dump|moon)|is \w+ going to)\b/.test(said);
}

/**
 * A SIZE WITH NO UNIT. "ape 100 into catboy": 100 dollars or 100 coins?
 *
 * Clear: "$100", "100$", "100 dollars/bucks/usd/usdc", "100 catboy",
 * "100 tokens" — a unit or the coin's own name after the number. Unclear: the
 * number followed by a preposition ("100 into", "500 of") or by
 * "<coin> worth" with nothing after it ("50 sol worth": 50 SOL, or $50 of
 * SOL?). Only the ENTRY's size is checked; prices are a different question.
 */
const PREPOSITION = new Set(["of", "into", "in", "on", "at", "for", "to", "and", "worth", "with"]);

function unitless(said: string, spec: OrderSpec): string | null {
  const a = spec.entry?.amount;
  if (!a || (a.kind !== "usd" && a.kind !== "tokens")) return null;
  const n = String(a.value);
  const num = n.replace(".", "\\.");
  /* "$100" anywhere settles it, wherever else 100 appears ("sell 100% at"). */
  if (new RegExp(`\\$\\s*${num}(?![\\d.])`).test(said)) return null;
  /* A percentage or a multiple is never the size: "100%", "2x". */
  const re = new RegExp(`(^|[^\\d.$])${num}(?![\\d.%x])(\\$)?\\s*([a-z]+)?\\s*([a-z]+)?`, "g");
  let found = false;
  for (const m of said.matchAll(re)) {
    found = true;
    const [, , dollarAfter, w1, w2] = m;
    if (dollarAfter || /\$\s*$/.test(said.slice(0, (m.index ?? 0) + m[1].length))) return null;
    if (!w1 || PREPOSITION.has(w1)) continue;
    if (w2 === "worth" && !/\bworth\s+of\b/.test(said)) continue;
    return null; // a unit, or the coin's own name
  }
  return found ? n : null;
}

/**
 * EVERY PRICE IN THE ORDER MUST BE ONE THE PERSON SAID.
 *
 * unplacedNumbers() checks the other direction — every number said lands in
 * the order. This checks that nothing landed in the order that was never
 * said. "yo exit my sol" came back as a sell resting at $140, today's price,
 * which nobody mentioned (street exam, 4 Dec 2026): a reader filling an empty
 * slot with a plausible number, the exact thing a transcriber never does.
 *
 * Checked: every trigger value (a limit, a stop, a target, a multiple, a
 * percentage). A multiple may have been said as a percentage ("+30%" is
 * 1.3x) or a word ("doubles"). Sizes are not checked here — "sell my sol" is
 * 100% without saying 100 — and an order the compiler converted (spec
 * .conversions, e.g. a market cap read as a price) is trusted as converted.
 * Returns the invented value, or null.
 */
function inventedPrice(said: string, spec: OrderSpec): string | null {
  if (spec.conversions?.length) return null;
  const nums: number[] = [];
  for (const m of said.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([km])?(?![a-wyz])/g)) {
    let n = Number(m[1].replace(/,/g, ""));
    if (m[2] === "k") n *= 1_000;
    if (m[2] === "m") n *= 1_000_000;
    if (Number.isFinite(n)) nums.push(n);
  }
  if (/\bdoubles?\b|\bdoubled\b/.test(said)) nums.push(2);
  if (/\btriples?\b|\btripled\b/.test(said)) nums.push(3);
  if (/\bhalf\b|\bhalves\b/.test(said)) nums.push(50);
  const saidIt = (v: number) => nums.some((n) => Math.abs(n - v) <= Math.max(1e-9, Math.abs(v) * 0.001));

  const values: { v: number; ok: (v: number) => boolean }[] = [];
  const triggers = [spec.entry?.trigger, ...spec.exits.map((x) => x.trigger)];
  for (const t of triggers) {
    if (!t) continue;
    if (t.kind === "priceAbsolute") values.push({ v: t.value, ok: saidIt });
    else if (t.kind === "priceMultiple")
      values.push({ v: t.value, ok: (v) => saidIt(v) || saidIt(Math.round((v - 1) * 10000) / 100) || saidIt(Math.round((1 - v) * 10000) / 100) });
    else if (t.kind === "drawdownFromEntry" || t.kind === "trailingStop") values.push({ v: t.percent, ok: saidIt });
  }
  for (const { v, ok } of values) if (!ok(v)) return `${v}`;
  return null;
}

/** The coin as the person would say it, for the question. */
function coinWord(spec: OrderSpec): string {
  const t = spec.entry?.token ?? "it";
  return /^(this|it|that)$/i.test(t) ? "this coin" : t.toUpperCase();
}

/**
 * Null when the order may go ahead; otherwise what cipher says instead.
 * `said` is the sentence after normaliseSpeech (lower case, numbers as digits).
 */
export function guardSentence(said: string, picked: Compiled): Compiled | null {
  if (picked.intent.kind !== "order") return null;
  const s = said.toLowerCase();
  const say = (message: string): Compiled => ({
    version: picked.version,
    intent: { kind: "refusal", reason: "outOfScope", message },
    source: picked.source,
    warnings: [],
  });

  if (negated(s)) return say("You said not to, so I did nothing. Tell me what you do want and I'll do it.");
  if (narration(s)) return say("That sounds like something you already did, so I did nothing. Tell me what to do next — for example \"sell half my SOL at 180\".");
  if (advice(s)) return say("I can't tell you what to do — I place the orders you decide on. Say it as an order, like \"buy $50 of SOL\", and I'll do it.");

  const spec = picked.intent.spec;

  const made = s.trim() === "" ? null : inventedPrice(s, spec);
  if (made !== null) {
    return say(`That would use a price you didn't say (${made}), so I did nothing. Say it again with the price, or say "now" to sell at the market.`);
  }

  /*
   * TWO COINS IN ONE BUY. "buy $100 of sol and eth" bought SOL and dropped
   * ETH (street exam, 4 Dec 2026) — and split how? $50 each, or $100 each?
   * One coin per order; the person says them separately. Anything that is a
   * command word after the "and" ("and hold", "and stop at…") is not a coin.
   */
  const NOT_A_COIN = /^(hold|stop|sell|set|take|trail|put|add|then|wait|keep|also|place|target|tp|sl|cut|exit|get|dump|close|it|that|this|me|my|the|a|an|if|when|once|make|let|sit|ride|forget|leave|watch)$/;
  const pair = s.match(/\b(?:of|into|in|on)\s+([a-z][a-z0-9]{1,14})\s+(?:and|&|\+|n)\s+([a-z][a-z0-9]{1,14})\b/);
  if (spec.entry?.side === "buy" && pair && pair[1] !== pair[2] && !NOT_A_COIN.test(pair[2])) {
    return say(`One coin per order, so I did nothing. Say each one separately, like "buy $100 of ${pair[1].toUpperCase()}".`);
  }

  /*
   * A BUY THAT NAMES NO COIN. "buy $100" — the model filled in the coin on
   * screen and bought it (street exam, 4 Dec 2026). The person may well mean
   * that coin, but they did not say so, and a coin is the one thing never
   * guessed. Asked, with the coin on screen as the one-tap answer.
   */
  const buyClause = s.split(/,(?!\d)|;|\band\b|\bwith\b|\b(?:stop|sell|sl|tp|take|target|trail|then)\b/)[0];
  const leftover = buyClause
    .replace(/\$\s*[\d.,]+\s*[km]?|\b[\d.,]+\s*[km]?\b/g, " ")
    .replace(/\b(hey|sana|pls|please|can|could|you|i|want|wanna|to|me|just|now|quickly|quick|some|worth|of|for|buy|get|grab|ape|put|in|into|a|an|the|dollars?|bucks?|usd|usdc|at|market|okay|ok|yo)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
  /* No sentence at all (a caller with only the orders) has nothing to check. */
  if (s.trim() !== "" && spec.entry?.side === "buy" && spec.entry.amount.kind === "usd" && leftover === "") {
    const token = (spec.entry.token ?? "").toLowerCase();
    const name = /^(this|it|that|)$/.test(token) ? "this coin" : token.toUpperCase();
    const coinWordSaid = /^(this|it|that|)$/.test(token) ? "this" : token;
    const tail = s.slice(buyClause.length).trim();
    return {
      version: picked.version,
      intent: {
        kind: "clarify",
        question: `Buy $${spec.entry.amount.value} of which coin? ${name === "this coin" ? "" : `${name} is on screen.`}`.trim(),
        options: [{ label: `$${spec.entry.amount.value} of ${name}`, sentence: `buy $${spec.entry.amount.value} of ${coinWordSaid}${tail ? ` ${tail}` : ""}` }],
      },
      source: picked.source,
      warnings: [],
    } as Compiled;
  }

  /*
   * A BARE "SELL" OR "BUY". "Sell." — one reader asked what and how much,
   * the other sold everything, and they agreed often enough for it to go
   * through (street exam, 4 Dec 2026). With no coin, no size and nothing
   * else, the sentence says nothing to act on: always asked, never left to
   * how a model feels that minute.
   */
  /* "close" and "exit" alone are not here: they already mean "sell
     everything" in the grammar (TYPOS in compile.ts), the user's call. */
  if (/^\s*(sell|buy|sell it|buy it|dump|dump it|ape)\s*[.!?]?\s*$/.test(s) && spec.entry) {
    const token = (spec.entry.token ?? "").toLowerCase();
    const coin = /^(this|it|that|)$/.test(token) ? "this coin" : token.toUpperCase();
    const word = /^(this|it|that|)$/.test(token) ? "this" : token;
    return {
      version: picked.version,
      intent: {
        kind: "clarify",
        question: spec.entry.side === "sell" ? `Sell how much of ${coin}?` : `Buy how much of ${coin}?`,
        options:
          spec.entry.side === "sell"
            ? [
                { label: `All my ${coin}`, sentence: `sell all my ${word}` },
                { label: `Half my ${coin}`, sentence: `sell half my ${word}` },
              ]
            : [],
        /* A buy's size is never suggested: typed, into the sentence. */
        ...(spec.entry.side === "buy" ? { fill: { template: `buy {} of ${word}`, expects: "size", example: "$50" } } : {}),
      },
      source: picked.source,
      warnings: [],
    } as Compiled;
  }

  /*
   * SIZED IN SOL, FOR ANOTHER COIN. "ape 0.5 sol into this" means spend
   * 0.5 SOL — the most common way memecoins are sized on Axiom — and an
   * order has no amount in SOL yet, so a reader can only turn it into 0.5
   * of the memecoin or $0.5. Refused by name until that amount exists.
   */
  const token = (spec.entry?.token ?? "").toLowerCase();
  const solSized = s.match(/\b(\d+(?:\.\d+)?)\s*(sol|solana|sols)\b(\s+worth)?\s+(of|into|in|on)\s+(\w+)/);
  if (solSized && !/^(sol|solana|sols)$/.test(solSized[5]) && !/^(sol|solana)$/.test(token)) {
    return say(`Sizing in SOL isn't supported yet, so I did nothing. Say it in dollars, like "buy $50 of this", or as a number of coins.`);
  }

  const n = unitless(s, spec);
  if (n !== null && spec.entry) {
    const coin = coinWord(spec);
    const side = spec.entry.side;
    /*
     * Each answer is a whole sentence that is re-read, so it must keep
     * everything else that was said: "ape 100 into catboy sl 50%" answers
     * "buy $100 of catboy sl 50%", never just "buy $100 of catboy". So the
     * size and the coin are rewritten and the rest of the sentence rides
     * along untouched.
     */
    const token = (spec.entry.token ?? "").toLowerCase();
    const said1 = s.replace(/\s+/g, " ");
    const at = said1.search(new RegExp(`(^|[^\\d.$])${n.replace(".", "\\.")}(?![\\d.])`));
    const rest = said1.slice(at < 0 ? 0 : at).replace(/^[^\d]*/, "").slice(n.length);
    const words = rest.trim().split(" ");
    let i = 0;
    let named = "";
    while (i < words.length && i < 3) {
      const w = words[i];
      if (PREPOSITION.has(w)) { i++; continue; }
      if (w === token || /^(this|it|that)$/.test(w) || (named === "" && i > 0 && w.length > 1 && !/\d/.test(w))) {
        named = w;
        i++;
        if (words[i] === "worth") i++;
      }
      break;
    }
    const coinSaid = named || token || "this";
    const tail = words.slice(i).join(" ");
    const end = tail ? ` ${tail}` : "";
    return {
      version: picked.version,
      intent: {
        kind: "clarify",
        question: `Do you mean $${n} worth of ${coin}, or ${n} ${coin}?`,
        options: [
          { label: `$${n} of ${coin}`, sentence: `${side} $${n} of ${coinSaid}${end}` },
          { label: `${n} ${coin}`, sentence: `${side} ${n} ${coinSaid}${end}` },
        ],
      },
      source: picked.source,
      warnings: [],
    } as Compiled;
  }
  return null;
}
