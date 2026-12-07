import { fixSpelling } from "./spelling.ts";

/**
 * HOW PEOPLE ACTUALLY SAY AN ORDER, rewritten into the words the grammar
 * reads. Every rule here is a sentence from the street exam (4 Dec 2026) that
 * was a clear order and came back asked or refused. Two passes, because some
 * rules need the words before numbers are turned into digits and "$", and the
 * others need the digits.
 */
export function beforeNumbers(text: string): string {
  /* Spelling first: "50 dollasr" has to be "dollars" before the "$" rule
     looks for it, or the size is left with no unit. */
  let t = fixSpelling(text);

  /* "dolasr", "dolars", "dollasr": dollars, two letters swapped past what
     the one-edit speller reaches. */
  t = t.replace(/\bdoll?(?:asr|ars|ras|lars|alrs|arss)\b/g, "dollars");

  /* "do one thing, buy $40 of sol" — a figure of speech, not a number. */
  t = t.replace(/\bdo\s+one\s+(?:thing|hting|thign)\b\s*,?/g, " ");

  /* Typed fast: "biy", "buu". Three letters, too short for the spelling pass. */
  t = t.replace(/\b(?:biy|buu|bry|nuy|vuy)\b/g, "buy");

  /* Buy said in slang. Only where an order starts, so "snag" in the middle
     of a sentence is left alone. */
  t = t.replace(/(^\s*|[,;]\s*|\b(?:and|then|pls|please|sana)\s+)(?:scoop(?:\s+up)?|snag|pick\s+up|load\s+up\s+on|load)\b/g, "$1buy");

  /* "get me out of sol", "get out of sol" — the whole position. */
  t = t.replace(/\b(?:get\s+(?:me\s+)?out|exit)\s+of\s+(?:my\s+)?([a-z][a-z0-9]{1,14})\b/g, "sell all my $1");

  /* "a grand", "2 grand" as a SIZE is money, never coins: right after a
     buy verb. Elsewhere ("sell at 5 grand") it is only a number, which
     the scale words in normalise.ts already read. */
  const BUY = String.raw`\b(buy|put|ape|grab|spend|invest|get\s+me)\s+`;
  const WORD = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  t = t.replace(new RegExp(`${BUY}a\\s+grand\\b`, "g"), "$1 $$1000");
  t = t.replace(new RegExp(`${BUY}(\\d+(?:\\.\\d+)?|${WORD.join("|")})\\s*grand\\b`, "g"), (_, verb: string, n: string) =>
    `${verb} $${Math.round((WORD.includes(n) ? WORD.indexOf(n) + 1 : Number(n)) * 1000)}`);

  /* "2.5k of sol": thousands of SOL, ETH or BTC is not a size anyone means.
     A meme coin is different — "500k of bonk" is coins — so majors only. */
  t = t.replace(/(?<![$\d.])\b(\d+(?:\.\d+)?)k\s+(?:of\s+)?(sol|solana|eth|ethereum|btc|bitcoin)\b/g, "$$$1k of $2");

  /* "sab bech do" — sell everything. "bech do" is sell. */
  t = t.replace(/\bsab\s+bech\s+do\b/g, "sell everything");
  return t;
}

export function afterNumbers(text: string): string {
  let t = text;

  /* "2 and a half sol" is 2.5 SOL. Read as "2", then a coin called "and". */
  t = t.replace(/\b(\d+)\s+and\s+a\s+half\b/g, (_, n: string) => `${n}.5`);

  /* Hinglish: "$500 ka sol le lo", "sol mein $100 daal do". */
  t = t.replace(/(\$\d+(?:,\d{3})*(?:\.\d+)?)(?![\d.]|,\d)\s+(?:ka|ke|ki)\s+([a-z][a-z0-9]{1,14})\s+(?:le\s+lo|lelo|khareed\s+lo|kharid\s+lo|le\s+le)\b/g, "buy $1 of $2");
  t = t.replace(/\b([a-z][a-z0-9]{1,14})\s+(?:mein|me|main)\s+(\$\d+(?:,\d{3})*(?:\.\d+)?)(?![\d.]|,\d)\s+(?:daal\s+do|dal\s+do|laga\s+do)\b/g, "buy $2 of $1");

  /* Stops said as a size of loss. "max loss 10%", "with a 10% stop loss",
     "sl 50%", "cut it at -12%", "stop 10%" — all a stop 10% under the buy. */
  t = t.replace(/(?<!\btrail(?:ing)?\s)\b(?:max(?:imum)?\s+loss|sl|stop\s*loss|stop)\s+(?:of\s+|at\s+)?-?(\d+(?:\.\d+)?)%/g, "stop at -$1%");
  t = t.replace(/\bwith\s+an?\s+-?(\d+(?:\.\d+)?)%\s+stop(?:\s*loss)?\b/g, ", stop at -$1%");
  t = t.replace(/\bcut\s+(?:it|me)\s+(?:at|if\s+it(?:'s|\s+is)?\s+down)\s+-?(\d+(?:\.\d+)?)%/g, "stop at -$1%");

  /* Trailing stops said with the size first: "with a 15% trailing stop". */
  t = t.replace(/\bwith\s+an?\s+(\d+(?:\.\d+)?)%\s+trail(?:ing)?(?:\s+stop)?\b/g, ", trailing stop $1%");
  t = t.replace(/\btrail\s+(?:it|my\s+[a-z0-9]+)?\s*(?:by\s+)?(\d+(?:\.\d+)?)%/g, (m, n: string) =>
    /\bmy\s+/.test(m) ? m : `trailing stop ${n}%`);

  /* "get out below 120", "sell if it falls under 120": a stop at that price. */
  t = t.replace(/\b(?:get\s+(?:me\s+)?out|sell(?:\s+(?:it|all|everything))?|exit|bail)\s+(?:(?:if|when|once)\s+it\s+(?:falls|drops|goes|dips|breaks|is)\s+)?(?:below|under)\s+\$?(\d+(?:\.\d+)?)(?![\d%x])/g, "stop at $1");

  /* "tp 2x" is a target at twice the buy. */
  t = t.replace(/\btp\s+(?:at\s+)?(\d+(?:\.\d+)?x)\b/g, "take profit at $1");

  /* "take 25% off at 160, 25% at 180 and 50% at 220": each rung a sell. */
  t = t.replace(/\btake\s+(\d+(?:\.\d+)?%)\s+off\s+at\s+/g, "sell $1 at ");
  t = t.replace(/(\bsell\s+\d+(?:\.\d+)?%\s+at\s+\$?\d[\d.]*)((?:\s*(?:,|and|,\s*and)\s+\d+(?:\.\d+)?%\s+at\s+\$?\d[\d.]*)+)/g, (_, first: string, rest: string) =>
    first + rest.replace(/(,|and|,\s*and)\s+(\d+(?:\.\d+)?%)\s+at\s+/g, "$1 sell $2 at "));

  /* "tp1 160 for 50%" — a ladder rung written the way traders abbreviate it. */
  t = t.replace(/\btp\s*\d?\s+\$?(\d[\d.]*)\s+(?:for|on)\s+(\d+(?:\.\d+)?)%/g, "sell $2% at $1");

  /* "sell when it doubles" (already "2x" here), "target 2x": a multiple. */
  t = t.replace(/\b(sell(?:\s+(?:it|all|everything))?)\s+(?:when|once|if)\s+it\s+(?:hits\s+|reaches\s+|does\s+|goes\s+)?(\d+(?:\.\d+)?x)\b/g, "$1 at $2");
  t = t.replace(/\btarget\s+(?:at\s+|of\s+)?(\d+(?:\.\d+)?x)\b/g, "take profit at $1");

  /* A buy with no coin is the coin on screen: "buy $100", "buy $35 of it". */
  t = t.replace(/\b(buy|ape|grab|get\s+me|put)\s+(\$\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:of|in|into)\s+it\b/g, "$1 $2 of this");
  t = t.replace(/\b(buy|ape|grab|get\s+me)\s+(\$\d+(?:,\d{3})*(?:\.\d+)?)(?![\d.]|,\d)(?=\s*$|\s*[,;]|\s+(?:and|with|stop|then|sell|now)\b)/g, "$1 $2 of this");

  /* "100$ of sol": the sign written after the number. */
  t = t.replace(/(?<![\w$.])(\d+(?:,\d{3})*(?:\.\d+)?)\s*\$/g, "$$$1");

  /* A whole sentence that is only an amount and a coin, "$50 sol",
     "100$ of sol pls": the buy box, typed. A sell always says sell. */
  t = t.replace(/^\s*(?:(?:pls|please|yo|hey sana)\s+)*(\$\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:of\s+|in\s+|worth\s+of\s+)?([a-z][a-z0-9]*)(?:\s+(?:pls|please|now))*\s*[.!]*\s*$/, (m, amt: string, coin: string) =>
    /^(buy|sell|stop|of|in|now|pls|please|it|this)$/.test(coin) ? m : `buy ${amt} of ${coin}`);

  /* "take profit on half" with no price at all is selling half now. */
  if (!/\d/.test(t)) t = t.replace(/\btake\s+(?:profits?|some\s+profits?)\s+(?:on\s+|off\s+)?(half|a\s+third|a\s+quarter|everything|all)\b/g, "sell $1");
  /* "take some profits off 30%": the one number is the share, so it is the
     same sentence. Whole sentence only — any other number may be a price. */
  t = t.replace(/^(\s*(?:pls\s+|please\s+)?)take\s+(?:some\s+)?profits?\s+(?:on|off)\s+(\d{1,3}(?:\.\d+)?)\s*%(\s+of\s+(?:it|my\s+[a-z$]+))?(\s*[.!]?\s*)$/, "$1sell $2%$3$4");
  return t;
}
