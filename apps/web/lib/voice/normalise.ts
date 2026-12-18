/**
 * Spoken English → text the compiler can parse.
 *
 * Speech recognition returns words, and the grammar in lib/compiler wants
 * symbols. Nobody says "dollar sign five hundred" — they say "five hundred
 * dollars" — and no recogniser has ever heard "SOL" and written "sol" every
 * time. Without this layer the canonical sentence arrives as
 *
 *     by five hundred dollars of soul, sell a third at two x,
 *     stop the rest at fifty percent
 *
 * which parses to null, and voice looks broken when in fact the compiler is
 * doing exactly its job.
 *
 * THE RULE THIS FILE FOLLOWS: it rewrites form, never meaning. Every
 * transformation here is one a stenographer would make — a number word into a
 * digit, "percent" into "%", a homophone into the word that is a real trading
 * term. It never guesses at an amount, a side, or a token that was not said.
 * When it cannot tell, it leaves the words alone and the grammar refuses,
 * which is the outcome we want: a refusal costs one retry, a wrong guess that
 * reads plausibly in the readback costs a position.
 *
 * Pure and offline, so it is testable without a microphone.
 *
 * It runs on typed input too. "buy 500 dollars of sol" is a perfectly normal
 * thing to type and the grammar rejects it today for want of a $.
 */

import { plainCharacters } from "./characters.ts";
import { afterNumbers, beforeNumbers } from "./phrasing.ts";

/* Ones and teens. */
const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

/** Multipliers. "grand" and "k" both mean a thousand out loud. */
const SCALES: Record<string, number> = {
  hundred: 100, thousand: 1_000, grand: 1_000, million: 1_000_000,
  billion: 1_000_000_000,
};

/**
 * How a zero is said inside a price. "oh" is the common one — "oh point oh oh
 * four" — and "nought" is the same word in British English.
 *
 * ONLY NEXT TO "point", never alone. "oh" is also an interjection, and a
 * recogniser transcribes "oh, buy some sol" faithfully; treating that leading
 * "oh" as a digit would put a 0 in front of an order. Beside a decimal point
 * it cannot be anything else, and that is the only place this is consulted.
 */
const ZEROISH = /^(?:oh|o|nought|naught)$/;

/**
 * Homophones, fixed only where the wrong word is not itself a trading term.
 *
 * "by" → "buy" is safe because "by" never begins an order. "soul"/"sole" →
 * "sol" is safe because this app trades one market; it is exactly the kind of
 * assumption that stops being safe the moment a second token exists.
 *
 * cipher: hardcoded to SOL. Multi-token means resolving the spoken word
 * against the tradeable list instead, and refusing on an ambiguous match.
 */
const HOMOPHONES: Record<string, string> = {
  bye: "buy", "buy-in": "buy",
  soul: "sol", sole: "sol", saul: "sol", sal: "sol", salt: "sol",
  cell: "sell", sale: "sell",
  bok: "bonk", bonked: "bonk",
  slippage: "slippage", slipage: "slippage",
};

const isNumberWord = (w: string) =>
  w in UNITS || w in TENS || w in SCALES || w === "point";

/**
 * Collapse a run of number words into digits.
 *
 * Standard accumulator: units and tens add into the current group, "hundred"
 * multiplies it, and a big scale ("thousand", "million") flushes the group
 * into the total. "one thousand five hundred" is 1500, not 1000 then 500.
 *
 * "point" switches to decimals, so "two point five" is 2.5.
 */
function wordsToNumber(words: string[]): number | null {
  let total = 0;
  let current = 0;
  let seen = false;
  let decimals: string | null = null;

  for (const w of words) {
    if (w === "point") {
      decimals = "";
      /*
       * A RUN MAY BEGIN AT "point". "point oh oh four" is how a memecoin price
       * is said out loud, and `seen` stayed false through the decimal branch —
       * so the whole run returned null, the word "point" survived untouched,
       * and the digits after it were re-scanned as a separate whole number.
       * "point zero zero four" came out "point 4": a stop at four dollars
       * instead of four thousandths of one.
       */
      seen = true;
      continue;
    }
    if (decimals !== null) {
      /* A SCALE CLOSES THE DECIMAL AND MULTIPLIES IT. "one point five
         thousand" is 1500; without this the run failed at "thousand", the
         words were re-scanned in pieces and it came out "one point 5000". */
      if (w in SCALES) {
        total = Number(`${total + current}.${decimals}`) * SCALES[w];
        current = 0;
        decimals = null;
        continue;
      }
      // After "point", every digit is spoken alone: "five" then "one" is .51
      if (!(w in UNITS)) return null;
      decimals += String(UNITS[w]);
      continue;
    }
    if (w in UNITS) {
      current += UNITS[w];
      seen = true;
    } else if (w in TENS) {
      current += TENS[w];
      seen = true;
    } else if (w === "hundred") {
      current = (current || 1) * 100;
      seen = true;
    } else if (w in SCALES) {
      total += (current || 1) * SCALES[w];
      current = 0;
      seen = true;
    } else {
      return null;
    }
  }

  if (!seen) return null;
  /* "point" with no digits after it is the English word, not a number. The
     line above now counts it as seen, so without this "what's the point"
     scores zero and renders as "what's the 0". */
  if (decimals !== null && decimals.length === 0) return null;
  const whole = total + current;
  /* `decimals !== null`, not `decimals` — "" is falsy and so is "0", and
     "point zero" is a real way to end a price. */
  return decimals !== null ? Number(`${whole}.${decimals}`) : whole;
}

/**
 * Rewrite every run of number words in a sentence as digits.
 *
 * Done as a scan rather than a regex because a number is a *sequence* of
 * words whose length is not known in advance, and "a" only counts as one when
 * a scale word follows it — "a hundred" is 100, but "a third" is a fraction
 * the grammar already understands and must not be touched.
 */
function digitiseNumbers(text: string): string {
  const words = text.split(/\s+/);
  const out: string[] = [];

  /** The word at an index, stripped to letters — "four," and "four" are one. */
  const wordAt = (k: number) => (words[k] ?? "").replace(/[^a-z]/g, "");

  for (let i = 0; i < words.length; ) {
    const bare = words[i].replace(/[^a-z0-9.]/g, "");
    const leadingArticle = (bare === "a" || bare === "an") &&
      isNumberWord(wordAt(i + 1)) && wordAt(i + 1) in SCALES;
    /* "oh point oh oh four" opens on a zero that is not spelled "zero". */
    const leadingZeroish = ZEROISH.test(bare) && wordAt(i + 1) === "point";

    /*
     * A DIGIT MULTIPLIED BY A SCALE WORD — "1.5 thousand", "2 million",
     * "5 grand", "3 hundred".
     *
     * The scan only ever started on a number WORD, so "1.5" was passed
     * through untouched and the bare "thousand" behind it scored 1000 on its
     * own: "at 1.5 thousand" became "at 1.5 1000", two numbers where the user
     * said one. Reported live, 23 Sep 2026 — the order was refused for four
     * numbers it could not place, and two of them were halves of the same
     * price. "1.5k" already worked; only the spelled-out scale did not.
     *
     * The prefix is carried so "$1.5 thousand" keeps its dollar sign, which
     * is the difference between a size and a price further down the pipeline.
     */
    const literal = /^\d[\d,]*(?:\.\d+)?$/.test(bare) ? Number(bare.replace(/,/g, "")) : null;
    if (literal !== null && wordAt(i + 1) in SCALES) {
      let value = literal;
      let k = i + 1;
      /* Consecutive scales compound: "2 hundred thousand" is 200,000. */
      while (k < words.length && wordAt(k) in SCALES) {
        value *= SCALES[wordAt(k)];
        k += 1;
      }
      const prefix = words[i].match(/^[^\d]*/)?.[0] ?? "";
      const tail = words[k - 1].match(/[^a-z0-9]+$/)?.[0] ?? "";
      out.push(prefix + String(value) + tail);
      i = k;
      continue;
    }

    if (!isNumberWord(bare) && !leadingArticle && !leadingZeroish) {
      out.push(words[i]);
      i += 1;
      continue;
    }

    // Take the longest run of number words starting here.
    let j = leadingArticle ? i + 1 : i;
    const run: string[] = [];
    let sawPoint = false;
    while (j < words.length) {
      const w = wordAt(j);
      /* A zero synonym counts once the run has reached its decimal point, or
         when it is the digit immediately before one. Nowhere else. */
      const zeroish = ZEROISH.test(w) && (sawPoint || wordAt(j + 1) === "point");
      /*
       * "A HUNDRED AND FIFTY" IS ONE NUMBER. British and Indian English put
       * an "and" after the hundreds, and the run stopped at it: "a hundred
       * and fifty dollars" came out "100 and $50", two sizes where one was
       * said, and the order was refused (street exam, 4 Dec 2026). The "and"
       * is skipped only between a hundred/thousand/million and a number word
       * that continues it — "buy 2 and sell 3" is untouched.
       */
      /*
       * A NUMBER ENDS AT PUNCTUATION. "at one hundred and sixty, twenty five
       * percent at..." ran on through the comma and came out "185%" — two
       * numbers said as one (street exam, 4 Dec 2026). A comma is where the
       * speaker, or the transcriber, put a break.
       */
      if (j > i && /[,.;!?]$/.test(words[j - 1]) && !/\d[.]$/.test(words[j - 1])) break;
      const prev = run[run.length - 1];
      if (w === "and" && prev && (prev === "hundred" || prev in SCALES) && (wordAt(j + 1) in UNITS || wordAt(j + 1) in TENS)) {
        j += 1;
        continue;
      }
      if (!isNumberWord(w) && !zeroish) break;
      if (w === "point") sawPoint = true;
      run.push(zeroish ? "zero" : w);
      j += 1;
    }

    /*
     * "ONE TWENTY" IS 120, the way prices are said out loud — "one twenty",
     * "two fifty", "one twenty five". The accumulator added them (1 + 20 =
     * 21), so "a target price of one twenty dollars" armed a sell at $21:
     * a target the user placed above the market became a stop far below it.
     * A single digit followed directly by a tens word is never how anyone
     * says 21 ("twenty one" is), so it is always hundreds.
     */
    const u = UNITS[run[0]];
    const n =
      run.length >= 2 && u >= 1 && u <= 9 && run[1] in TENS
        ? (() => {
            const rest = wordsToNumber(run.slice(1));
            return rest === null ? null : u * 100 + rest;
          })()
        : wordsToNumber(run);
    if (n === null) {
      out.push(words[i]);
      i += 1;
      continue;
    }

    /* Punctuation that ended the run travels with the number, or "fifty
       percent, stop the rest" loses its comma and the clauses merge. */
    const tail = words[j - 1].match(/[^a-z0-9]+$/)?.[0] ?? "";
    out.push(String(n) + tail);
    i = j;
  }

  return out.join(" ");
}

/**
 * The whole pipeline, in the order the steps depend on each other.
 *
 * Numbers become digits first, because every rule after this one matches
 * against a digit: "$" has to attach to a number, "%" has to follow one, and
 * "x" has to be multiplied by one.
 */
export function normaliseSpeech(raw: string): string {
  let t = ` ${plainCharacters(raw).toLowerCase().trim()} `;
  /* "$1,000" is one number. Left in, its comma ended the buy's clause and
     "buy $1,000 of sol at 95" lost the 95 (19 Dec 2026). */
  /* Only real thousands: 1,000 and the Indian 1,00,000. "0,001" is a decimal
     comma, and guards/sentence.ts asks about those. */
  t = t.replace(/(?<![\d.,])(?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d?(?:,\d{2})+,\d{3})(?!\d|,\d)/g, (n) => n.replace(/,/g, ""));

  // Filler that recognisers faithfully transcribe and the grammar chokes on.
  /* Not the "like" of "i'd like $20 of sol": that one is the verb. */
  t = t.replace(/\b(?:um|uh|erm|(?<!\bi'?d\s|\bwould\s)like|please|okay|ok|hey|yo)\b/g, " ");

  /* "100$" is "$100": the sign after the number, as many people type it.
     The grammar only knew the sign in front, read no size, and turned "buy
     100$ of sol with a stop at 120" into a stop on coins already held
     (street exam, 4 Dec 2026). */
  t = t.replace(/(\d[\d,]*(?:\.\d+)?)\s*\$/g, "$$$1");

  // Homophones, whole words only.
  t = t.replace(/\b[a-z-]+\b/g, (w) => HOMOPHONES[w] ?? w);

  /*
   * "BY" → "BUY" ONLY WHERE AN ORDER COULD START, which is what the note on
   * HOMOPHONES always claimed and the code did not do.
   *
   * It sat in the table and rewrote every "by" in the sentence, so "trail my
   * sol by 40%" became "trail my sol buy 40%" and stopped parsing — and this
   * runs on TYPED text as well as spoken, so it broke a sentence nobody
   * dictated. "By" is a perfectly ordinary preposition in the middle of an
   * instruction: trail BY 40%, stop BY 20%, down BY half.
   *
   * At the front of the string or the front of a clause it is the transcriber
   * mishearing the verb, which is the case this exists for and the only one.
   *
   * `^\s*` rather than `^`, because the pipeline pads the string with a space
   * at both ends so that every `\b` rule after it has something to anchor
   * against. A bare `^` matches the pad and never the word.
   */
  t = t.replace(/(^\s*|[,;]\s*|\b(?:and|then)\s+)by\b/g, "$1buy");

  t = beforeNumbers(t);
  t = digitiseNumbers(t);

  // "five hundred dollars" → "$500". Also "bucks", and "usd" as spoken.
  t = t.replace(/\b(\d[\d.,]*)\s*(?:dollars?|bucks?|usd|usdc)\b/g, "$$$1");

  // "fifty percent" → "50%".
  /* And the ways it gets typed: "percentage", and misspellings of both —
     found live, "30 percantage" was a bare 30 and the sell was lost. */
  t = t.replace(/\b(\d[\d.]*)\s*(?:per\s?cent\w*|perc[a-z]*|prc?n?t\w*|pct)\b/g, "$1%");

  /* "two x", "two times", "double" → "2x". The recogniser writes the bare
     letter as "x" or "ex" depending on how it was said. */
  t = t.replace(/\b(\d[\d.]*)\s*(?:x|ex|times)\b/g, "$1x");
  t = t.replace(/\bdoubles?\b/g, "2x");

  /*
   * "81.5k" → "81500". Found live, 19 Sep 2026: "buy 0.001 btc when it
   * reaches 81.5k" read the price as $81 — the rules that read a price stopped
   * at the "k". Written out here, once, no price pattern can miss it.
   */
  t = t.replace(/\b(\d[\d,]*(?:\.\d+)?)\s*k\b/g, (_, n: string) =>
    String(Math.round(Number(n.replace(/,/g, "")) * 1_000 * 1e6) / 1e6),
  );

  /*
   * "3.4m" → "3400000", but ONLY where it cannot be a duration.
   *
   * "m" means minutes as readily as millions — "show me the 5m chart" — which
   * is why this rule did not exist and millions were left alone. The cost of
   * leaving them was silent: "sell at 3.4m" parsed the price as 3.4 and
   * dropped the exit, because the patterns that read a price stop at the "m"
   * exactly as they stopped at the "k".
   *
   * So it expands only where a duration cannot be meant:
   *   after a "$"          — "$3.4m" is money, never four minutes
   *   after at / to / @    — the words that introduce a price
   *   with a decimal point — intervals are 1m, 5m, 15m, never 3.4m
   *
   * "show me the 5m chart" matches none of those and survives untouched.
   */
  const scale = (n: string, by: number) =>
    String(Math.round(Number(n.replace(/,/g, "")) * by * 1e6) / 1e6);

  t = t.replace(/(\$\s*)(\d[\d,]*(?:\.\d+)?)\s*([mb])\b/g, (_, sign: string, n: string, unit: string) =>
    `${sign}${scale(n, unit === "b" ? 1e9 : 1e6)}`,
  );
  /* "to" introduces a price AND an interval — "switch to 15m" is fifteen
     minutes, not fifteen million. The navigation verbs are the tell, and
     excluding them leaves "when it drops to 3.4m" working. */
  t = t.replace(
    /(?<!\b(?:switch|go|change|move|jump|flip|back)\s)\b(at|to|@)\s+(\d[\d,]*(?:\.\d+)?)\s*([mb])\b/g,
    (_, word: string, n: string, unit: string) => `${word} ${scale(n, unit === "b" ? 1e9 : 1e6)}`,
  );
  t = t.replace(/\b(\d[\d,]*\.\d+)\s*([mb])\b/g, (_, n: string, unit: string) =>
    scale(n, unit === "b" ? 1e9 : 1e6),
  );
  t = t.replace(/\btriples?\b/g, "3x");

  // Spoken signs. The grammar ignores a stop's sign, but "-50%" is what a
  // person means and what they will read back in the confirmation.
  t = t.replace(/\b(?:minus|negative|down)\s+(?=[\d$])/g, "-");

  // "k" and "m" spoken after a digit: "five k" is already "5000" via SCALES,
  // but "5 k" typed or transcribed as a letter needs closing up.
  t = t.replace(/\b(\d[\d.]*)\s+([km])\b/g, "$1$2");

  // Recognisers punctuate generously; the grammar reads clause order, not
  // sentences, and a full stop mid-order splits nothing useful.
  t = t.replace(/[.](?=\s|$)/g, " ");

  t = afterNumbers(t);
  return t.replace(/\s+/g, " ").trim();
}
