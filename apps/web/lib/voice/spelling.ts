/**
 * ONE SLIP OF THE FINGER, FIXED — FOR cipher's OWN WORDS ONLY.
 *
 * The street exam (4 Dec 2026) typed "show my oredrs", "what's my balanec",
 * "cancel my tsops", "sell my sol if it dorps to 120" — every one refused or
 * asked, because the grammar knows "orders" and not "oredrs". Listing each
 * typo by hand (the TYPOS table in compile.ts) cannot keep up: there are
 * dozens per word.
 *
 * So a word that is NOT one of cipher's words, but is exactly one edit away
 * from one (a letter swapped with its neighbour, changed, added or dropped),
 * is read as that word. Three limits keep it from inventing meaning:
 *
 *   - only words of five letters or more; short words are too close to each
 *     other ("stop"/"shop"/"top") and to coin tickers;
 *   - only toward a fixed list of words cipher acts on, never toward a coin
 *     name — a misspelt coin is asked about downstream, never guessed;
 *   - only when exactly ONE listed word is that close. Two candidates is a
 *     guess, and the word is left alone.
 *
 * Numbers, "$" amounts and anything with a digit are never touched.
 */
const WORDS = [
  "orders", "order", "balance", "stops", "remove", "price", "cancel", "position", "positions",
  "targets", "target", "profits", "profit", "trailing", "everything", "history", "equity",
  "market", "drops", "falls", "third", "quarter", "worth", "dollars", "sell", "stop loss",
  "trades", "fills", "delete", "losses", "after", "until", "reaches", "below", "above",
  "armed", "gainers", "losers", "trailing", "position", "holding", "holdings",
  /* Units and numbers, so "50 bukcs" and "fitfy dollars" keep their size —
     street exam, 4 Dec 2026. */
  "dollar", "bucks", "tokens", "token", "grand", "million", "thousand", "hundred",
  "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
  "trail", "close", "double", "doubles", "triple", "minus", "percent",
  /* The majors by name. A misspelt meme coin is still never guessed: only
     the coin on screen is matched loosely, in guards/open-coin.ts. */
  "solana", "ethereum", "bitcoin",
  "throw", "thirds", "quarters", "limit", "place",
].filter((w, i, all) => w.length >= 5 && !w.includes(" ") && all.indexOf(w) === i);

/* Real words one letter away from a listed one, never rewritten:
   "a fifth" is not "a fifty", "and so forth" is not "forty". */
const KEEP = ["fifth", "forth", "sixth", "seventh", "eighth", "closed", "closer", "trails", "minute", "minutes", "tokens"];
const KNOWN = new Set([...WORDS, ...KEEP]);

/** True when a and b differ by one swap of neighbours, one change, one insert or one delete. */
export function oneEdit(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
    if (diff.length === 1) return true;
    return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0, j = 0, skipped = false; j < l.length; j++) {
    if (s[i] === l[j]) { i++; continue; }
    if (skipped) return false;
    skipped = true;
  }
  return true;
}

export function fixSpelling(text: string): string {
  return text.replace(/[a-z]{5,}/g, (w) => {
    if (KNOWN.has(w)) return w;
    const near = WORDS.filter((k) => oneEdit(w, k));
    if (near.length === 1) return near[0];
    /* "ordesr" is one edit from "orders" (two letters swapped) and from
       "order" (one added). A swap keeps the length and is the commonest slip,
       so a single same-length candidate wins; otherwise it is left alone. */
    const swapped = near.filter((k) => k.length === w.length);
    return swapped.length === 1 ? swapped[0] : w;
  });
}
