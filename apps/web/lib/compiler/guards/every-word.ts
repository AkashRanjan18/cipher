import type { Amount, Compiled, OrderSpec, Trigger } from "@cipher/shared";
import { resolveMarket } from "../../market/markets.ts";
import { fixSpelling } from "../../voice/spelling.ts";
import { closesPosition, SIDES } from "../verbs.ts";
import { namesOpenCoin } from "./open-coin.ts";

/**
 * EVERY WORD THE PERSON SAID HAS TO BE ACCOUNTED FOR, OR NOTHING TRADES.
 *
 * The readers look for an order INSIDE a sentence and say nothing about the
 * rest of it. So "how do i sell my sol", "i'm not selling my sol", "my friend
 * said buy $50 of sol" and "cancel my stop at 90" all placed orders: 110 of
 * 199 such sentences did, 19 Dec 2026. The guards before this one were a list
 * of bad phrases, and there is always another phrase.
 *
 * This one is the other way round. The words an order is made of are a short
 * list — a thousand real orders in the street exams use about ninety — so the
 * list is of those, and one word outside it means the sentence said something
 * the order does not carry. Then:
 *
 *   it said no, or it is about an order already placed   refused, by name
 *   anything else                                        ASKED: "Did you
 *       mean:" with the order written out plainly as one button
 *
 * It asks rather than refuses because most odd words are only slang, and one
 * tap is cheaper than typing it again. unplacedNumbers() is the same rule for
 * numbers; this is the half that was missing.
 *
 * TO TEACH SANA A WORD, ADD IT HERE — but only a word that can never change
 * what the order should do. "maybe", "not", "or", "how", "before" never can.
 */
const WORDS = new Set(
  (
    /* opening and closing */
    "buy buying purchase purchasing ape aping grab grabbing cop get put putting throw chuck toss cheeky scoop snag long sell selling dump dumping offload unload close exit " +
    "use cash place set add arm create make take taking lock book secure move change update raise lower shift tighten adjust replace " +
    /* what, and how much */
    "of my me the a an this that it its it's them these those all everything entire whole full half halves third thirds quarter quarters rest remaining remainder other position bag bags holdings holding " +
    "coin coins token tokens worth dollar dollars buck bucks usd usdc k m x percent pct percentage some profit profits each amount size sized total " +
    /* when, at what price */
    "at to on in into for from by with and then when whenever if once until till after as soon only while " +
    "price market limit order orders stop stops stoploss sl loss losses cut target targets tp tps trail trailing trails level entry dip dips " +
    "drop drops dropping fall falls falling hit hits reach reaches touch touches cross crosses go goes going get gets break breaks dump dumps tank tanks crash crashes lose loses rise rises rising pump pumps moon moons climb climbs double doubles triple triples " +
    "up down under below above over back off out away gain gains cap mcap marketcap mc trades trading current currently wait look pull pulls pullback retrace retraces retracement slide slides slips another more higher lower gain loses lose " +
    /* manner, which is the only way it is done anyway */
    "now right immediately instantly quick quickly fast asap please pls plz kindly thanks thank you thx sana hey hi yo ok okay yes yeah yep bro man just go ahead anyway exactly also plus so well here " +
    /* the settings a person can say */
    "slippage slip max maximum min minimum priority fee fees turbo normal speed mev private privately public submission protection protected tip jito sol sols solana"
  ).split(/\s+/),
);

/* A slip of two neighbouring letters in one of those words is that word:
   "rihgt now", "palce a limit". Five letters or more, as for a coin's name. */
const SWAPPED = new Set([...WORDS].filter((w) => w.length >= 5).flatMap((w) => [...w].slice(1).map((c, i) => w.slice(0, i) + c + w[i] + w.slice(i + 2))));

/** Said no, or took it back. Nothing after this is worth guessing at. */
const SAID_NO =
  /\b(don'?t|do not|never|not|won'?t|wouldn'?t|can'?t|cannot|couldn'?t|shouldn'?t|didn'?t|ain'?t|nvm|never\s*mind|jk|kidding|joking|cancel|undo|scratch that|forget (?:it|that|about)|ignore|no need|avoid|hold off|wait no|no wait)\b/;
/** The few shapes where those words are part of a real order. */
const NOT_A_NO = /\b(?:don'?t|do not|no)\s+(?:wait|waiting|delay)(?!\w)(?!\s+for)|\b(?:no|not)\s+(?:more|higher|less|lower|worse)\s+than\b[^,.;]*\bslip\w*|\bslip\w*\b[^,.;]*\b(?:no|not)\s+(?:more|higher)\s+than\b/g;

/** About an order that is already resting. */
const ALREADY_PLACED = /\b(cancel|remove|delete|clear|kill|undo|disable|turn off)\b[^.;]*\b(stops?|sl|targets?|tp|trail\w*|limits?|orders?|buy|sell|exits?|rules?)\b/;

/** Whole phrases that mean only "do this", read as one piece. */
const HARMLESS = [
  /\b(?:when|if|once|until|till|after)\s+(?:the\s+)?[a-z0-9]+\s+(?:is|are)\b/g,
  /\b(?:more|higher|lower|less)\s+than\s+(?=(?:the\s+)?(?:current|market|this|now)\b)/g,
  /\b(?:and\s+)?(?:just\s+)?(?:hold|hodl)(?:\s+it)?\s*[.!]*$/g,
  /\bif\s+(?:i'?m|i\s+am)\s+wrong\b/g,
  /\b(?:craps?|crapping|shits?)\s+(?:out|itself|the\s+bed)\b/g,
  /\binstant\s+(?:fill|buy|sell)\b/g,
  /\bsize\s+is\b/g,
  /\bfull\s+send(?:\s+on)?\b/g,
  /\bcatch\s+(?:the|a|this)\s+(?:falling\s+)?knife(?:\s+on)?\b/g,
  /\b(?:this|my|that)\s+(?:shit|trash|garbage|junk|crap)\b/g,
  /\b(?:nuke|kill|flatten|liquidate|nuking)\s+(?:my|the|this)\b/g,
  /\bpanic\s+(?=buy|sell)/g,
  /\bchop\s+up\b/g,
  /\bpick(?:ing)?\s+up\b/g,
  /\blet'?s\s+(?:ride|roll|do\s+it)\b/g,
  /\bsplit\s+(?:my|the)\s+(?:exits?|sells?|position)\b/g,
  /\bthis\s+(?:second|minute|instant)\b/g,
  /\b(?:use|using|with)\s+(?=\$)/g,
  /\b(?:i|we)\s+(?:want|wanna|need)(?:\s+(?:you\s+)?to)?\b/g,
  /\b(?:i|we)(?:'?d|\s+would)\s+like(?:\s+(?:you\s+)?to)?\b/g,
  /\b(?:i'm|im|i am)\s+(?=buying|selling|aping|dumping|putting|grabbing|purchasing)/g,
  /\blet'?s\s+(?=buy|sell|get|go|ape|grab|put|dump)/g,
  /\b(?:i|we)\s+(?:own|have|hold|got)\b/g,
  /\bonce\s+(?:it'?s\s+|it\s+is\s+)?(?:bought|filled|in)\b/g,
  /\b(?:after|when|once)\s+(?:it|that|the\s+(?:buy|order|limit))\s+(?:fills?|executes?|goes\s+through)\b/g,
];

const num = (n: number) => (Math.abs(n) >= 1e-6 ? String(Number(n.toPrecision(12))) : n.toFixed(14).replace(/0+$/, ""));

/** The words the order does not answer for, in the order they were said. */
export function strayWords(said: string, spec: OrderSpec, coin?: string): string[] {
  let t = fixSpelling(said.toLowerCase().replace(/[‘’]/g, "'"));
  t = t.replace(NOT_A_NO, " ");
  for (const h of HARMLESS) t = t.replace(h, " ");
  /* "trail 10% off the high" names the high. "sell my sol at the top" does
     not name a price, and neither does "at a profit": both sold at once. */
  if (/\btrail/.test(t)) t = t.replace(/\b(?:off|from|below|behind|under)\s+(?:the|its)\s+(?:(?:all[\s-]time\s+)?high|peak|top)\b/g, " ");
  const vague = t.match(/\b(?:at|in|into|for)\s+(?:a|an|some|the)?\s*(?:(?:good|big|small|nice|better|best|decent)\s+)?(?:profits?|loss|gain|price)\b(?!\s*(?:of\s+)?[$\d]|\s+(?:at|to|is|on|drops?|falls?|hits?|reaches)\b)/g)?.filter((m) => !/\bat\s+(?:the\s+)?price$/.test(m)) ?? [];
  for (const v of vague) t = t.replace(v, " ");
  const open = coin ? resolveMarket(coin)?.name : undefined;
  const token = (spec.entry?.token ?? "").toLowerCase();
  const ours = (w: string) =>
    w === token || w === `${token}s` || `${w}s` === token || token.split(/\s+/).includes(w) ||
    (coin ? namesOpenCoin(w, coin, open) || (open ?? coin).toLowerCase().split(/[^a-z0-9]+/).includes(w)
      : /^(this|it|that)$/.test(token) && resolveMarket(w) !== null);

  const out: string[] = [...vague];
  /* "buy up to $50": a ceiling, not a size. "goes up to $120" is a price. */
  if (new RegExp(`\\b(?:${SIDES})\\s+(?:me\\s+)?up\\s+to\\b`).test(t)) out.push("up to");
  /* "sol" is also a coin, so it is only an ordinary word when it is ours or
     sits beside a tip or fee ("tip 0.01 sol"). */
  const aboutFees = /\b(tip|fee|priority|jito)\b/.test(t);
  for (const m of t.matchAll(/[a-z][a-z0-9']*|\?|-\s*\$\s*\d[\d.,]*|\d[\d.,]*\s*-\s*\$?\s*\d[\d.,]*|[^\x00-\x7f]+/g)) {
    const w = m[0].replace(/'$/, "");
    if (/^(sol|sols|solana)$/.test(w)) {
      if (!ours(w) && !aboutFees) out.push(w);
      continue;
    }
    /* A digit glued to its unit ("500k", "2x", "tp1") is a number's business. */
    const before = t[(m.index ?? 0) - 1] ?? " ";
    if (/\d/.test(before) && /^(k|m|b|x|bn|mil|th|st|nd|rd)$/.test(w)) continue;
    if (/^(tp|sl|target|stop)\d$/.test(w)) continue;
    if (WORDS.has(w) || SWAPPED.has(w) || ours(w)) continue;
    out.push(w);
  }

  /*
   * ONE ORDER PER VERB. "buy $50 of sol and sell" has only ordinary words in
   * it, and the second instruction would be dropped without a sound.
   */
  const verbs = [...t.matchAll(new RegExp(`\\b(?:${SIDES})\\b`, "g"))].map((m) => m[0]).filter((v) => !/^put/.test(v));
  const sells = verbs.filter(closesPosition).length;
  const buys = verbs.length - sells - (t.match(/\bget\s+me\s+(?:out|rid)\b/g)?.length ?? 0);
  const placedSells = spec.exits.length + (spec.entry?.side === "sell" ? 1 : 0);
  /* "dump this now, market sell all my sol" says one sale twice. */
  const allOfIt = spec.entry?.side === "sell" && spec.entry.amount.kind === "percentOfPosition" && spec.entry.amount.value === 100;
  if (sells > placedSells && !allOfIt) out.push("sell");
  if (buys > (spec.entry?.side === "buy" ? 1 : 0)) out.push("buy");
  return out;
}

function size(a: Amount, coin: string, held: boolean): string {
  if (a.kind === "usd") return `$${num(a.value)}${coin ? ` of ${coin}` : ""}`;
  if (a.kind === "tokens") return `${num(a.value)} ${coin}`.trim();
  return `${a.value === 100 ? "all" : `${num(a.value)}%`}${coin ? ` of ${held ? "my " : ""}${coin}` : ""}`;
}

/**
 * The order as the plainest sentence that says it, or null when it holds
 * something a sentence this plain would lose (a setting, a timed exit).
 */
export function plainOrder(spec: OrderSpec, coin: string): string | null {
  if (!/^[a-z][a-z0-9]{1,14}$/i.test(coin)) return null;
  const c = coin.toUpperCase();
  const e = spec.entry;
  if (e && (e.tipSol != null || (e.priority && e.priority !== "normal") || e.slippageBps !== 300 || e.privateSubmission === false)) return null;
  const level = (t: Trigger): string | null =>
    t.kind === "priceAbsolute" ? `$${num(t.value)}` : t.kind === "priceMultiple" ? `${num(t.value)}x` : t.kind === "drawdownFromEntry" ? `-${num(t.percent)}%` : null;
  const parts: string[] = [];
  if (e) {
    const at = e.trigger ? level(e.trigger) : "";
    if (at === null) return null;
    parts.push(`${e.side} ${size(e.amount, c, e.side === "sell")}${at ? ` at ${at}` : " now"}`);
  }
  for (const x of spec.exits) {
    const t = x.trigger;
    const all = x.amount.kind === "percentOfPosition" && x.amount.value === 100;
    const of = parts.length === 0 ? c : "";
    if (t.kind === "trailingStop") {
      if (!all) return null;
      parts.push(`${of ? `sell all of my ${c} with a` : "with a"} ${num(t.percent)}% trailing stop`);
      continue;
    }
    const at = level(t);
    if (!at) return null;
    const stop = t.kind === "drawdownFromEntry" || (t.kind === "priceAbsolute" && t.direction === "below");
    const target = t.kind === "priceAbsolute" && t.direction === "above";
    const share = x.amount.kind === "percentOfPosition" ? `${num(x.amount.value)}% ` : null;
    /* Stop and target keep their names: the word is what fixes the side. */
    parts.push(stop && share ? `stop ${all ? "" : share}at ${at}` : target && all ? `target at ${at}` : `sell ${size(x.amount, of, true)} at ${at}`);
  }
  return parts.join(", ") || null;
}

/**
 * Null when every word is accounted for. `reads` re-reads the plain sentence
 * and says whether it comes back as the same order: the button must do what
 * its own words say, so one that would not is never offered.
 */
export function everyWord(
  said: string,
  picked: Compiled,
  coin: string | undefined,
  reads: (sentence: string, spec: OrderSpec) => boolean,
): Compiled | null {
  if (picked.intent.kind !== "order") return null;
  const spec = picked.intent.spec;
  const stray = strayWords(said, spec, coin);
  if (stray.length === 0) return null;
  const no = saidNo(said, picked);
  if (no) return no;

  const refuse = (message: string): Compiled => ({
    version: picked.version,
    intent: { kind: "refusal", reason: "notUnderstood", message },
    source: picked.source,
    warnings: [],
  });

  /* A question about a trade already made is not offered that trade again. */
  if (/^\s*(?:why|did|didn'?t|have|has|had|who|whose|explain|what\s+(?:does|did|is|was)|does|was|were)\b/.test(said.toLowerCase())) {
    return refuse('That sounds like a question, so I did nothing. Say it as an order, like "sell half my SOL", and I\'ll do it.');
  }

  /* Another real coin in the sentence: which one is never guessed. */
  const named = (spec.entry?.token && !/^(this|it|that)$/i.test(spec.entry.token) ? spec.entry.token : coin) ?? "";
  const other = stray.find((w) => {
    const m = /^[a-z]/.test(w) ? resolveMarket(w) : null;
    return m && m.base.toLowerCase() !== named.toLowerCase();
  });
  if (other) return refuse(`That names ${named ? `${named.toUpperCase()} and ` : ""}${other.toUpperCase()}, so I did nothing. One coin per order: say each one separately.`);

  const words = [...new Set(stray)].slice(0, 4).join(" ");
  const plain = named && (!coin || namesOpenCoin(named, coin, resolveMarket(coin)?.name)) ? plainOrder(spec, coin ?? named) : null;
  if (!plain || !reads(plain, spec)) {
    return refuse(`I wasn't sure what "${words}" means there, so I did nothing. Say just the order, like "buy $50 of SOL, stop at -10%".`);
  }
  return {
    version: picked.version,
    intent: {
      kind: "clarify",
      question: `I wasn't sure about "${words}", so nothing has happened yet. Is this what you want?`,
      options: [{ label: plain[0].toUpperCase() + plain.slice(1), sentence: plain }],
    },
    source: picked.source,
    warnings: [],
  } as Compiled;
}

/**
 * A no, or a word about an order already placed. Checked on QUESTIONS too:
 * "don't buy sol" used to answer "how much?", and the next number bought it.
 */
export function saidNo(said: string, picked: Compiled): Compiled | null {
  if (picked.intent.kind !== "order" && picked.intent.kind !== "clarify") return null;
  const t = said.toLowerCase().replace(NOT_A_NO, " ");
  const message = ALREADY_PLACED.test(t)
    ? "I can't cancel one order by its details, so I did nothing. Say \"cancel my stops\", \"cancel my targets\" or \"cancel all my orders\"."
    : SAID_NO.test(t)
      ? "You said not to, so I did nothing. Tell me what you do want and I'll do it."
      : null;
  return message ? { version: picked.version, intent: { kind: "refusal", reason: "notUnderstood", message }, source: picked.source, warnings: [] } : null;
}
