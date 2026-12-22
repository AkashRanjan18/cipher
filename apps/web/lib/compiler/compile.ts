import {
  INTENT_VERSION,
  type Compiled,
  type CompileContext,
  type Intent,
  type Interval,
  type NavigateIntent,
  type OrderSpec,
} from "@cipher/shared";
import { readScale, statedScale, type RegistryToken } from "../market/registry.ts";
import { SIDES } from "./verbs.ts";
import { compactWords } from "../format.ts";
import { parseWithGrammar } from "./grammar.ts";
import { askForMissing, askForMissingTrigger } from "./missing.ts";
import { unconsumed } from "./unconsumed.ts";
import { rephrase, leftOpen } from "./rephrase.ts";
import { normaliseSpeech } from "../voice/normalise.ts";
import { fixSpelling } from "../voice/spelling.ts";
import { canYou, yesICan } from "./guards/can-you.ts";
import { heldSell } from "./held-sell.ts";
import { spellOpenCoin } from "./guards/open-coin.ts";
import { bareStop } from "./guards/bare-stop.ts";
import { resolveMarket, namesToken } from "../market/markets.ts";

/**
 * The router. One sentence in, one Intent out, always.
 *
 * Nothing called grammar.ts and nothing used the Intent union — the compiler
 * was a parser with no front door. This is the front door.
 *
 * ORDER IS THE WHOLE DESIGN. Every matcher below is a regex over the same
 * string, and several of them can match the same sentence: "sell half at 2x"
 * contains "sell", and a naive "sell" matcher would eat an order. So the
 * specific runs before the general, orders run before anything that merely
 * mentions a market, and the last line is always a refusal rather than a
 * guess. A compiler that guesses is worse than one that declines.
 *
 * It never returns null. A sentence nobody can parse is a `refusal` with a
 * reason, because "I didn't understand" and "cipher doesn't do that" and "it
 * isn't built yet" need three different answers and collapsing them is how a
 * product feels stupid.
 */

/** Cheap normalisation shared by every matcher: lowercase, collapsed spaces. */
function flatten(raw: string): string {
  return fixTypos(fixSpelling(normaliseSpeech(raw).toLowerCase().replace(/\s+/g, " ").trim()));
}

/**
 * The misspellings a hurried trader actually types.
 *
 * "by 50 dolars of sol" was read as fifty tokens of a coin called "dolars":
 * the unit that says DOLLARS was misspelt, so the dollar reading was lost
 * and the token reading — a hundred times the size — was what remained
 * (found 14 Nov 2026). Only whole words, and only ones with one meaning.
 */
const TYPOS: [RegExp, string][] = [
  [/\b(dolars?|dollers?|dollors?|dollrs?|dolla|dollas|dolar|doller)\b/g, "dollars"],
  [/\b(sel|sll|slel|seel)\b/g, "sell"],
  [/\b(buuy|byu|bui|bu|buyy)\b/g, "buy"],
  [/^by(?=\s+\$?\d)/, "buy"],
  [/\b(haf|hlf|hafl)\b/g, "half"],
  [/\b(stpo|sotp)\b/g, "stop"],
  [/\b(taget|tagret|targte)\b/g, "target"],
  /* Getting out, said the way people say it. "close my position" was answered
     with a note about perps and "exit" with "I only place orders". */
  [/^(close|exit|close out|get me out|im out|i'm out|i am out)(\s+of)?(\s+(my|the|this))?(\s+(position|bag|trade|it))?$/, "sell everything"],
];
/**
 * A STOP SAID AS A SENTENCE. "buy $100 of hype, and make sure i get out when
 * it's down 10%" has no word the grammar knew as a stop, so the "when" was
 * read as a condition on the BUY and the question came back "What price
 * should the buy trigger at?" — whose only button bought with no stop at all
 * (reported 14 Nov 2026). Only alongside a buy: there the fall is measured
 * from the fill, which is exactly what "stop at -10%" means.
 */
const SAID_STOP =
  /(?:\b(?:and|then)\s+)?(?:\bmake\s+sure\s+)?(?:\b(?:i|we|to|you)\s+)?\b(?:get\s+(?:me\s+)?out|exit|sell(?:\s+(?:it|everything|all|out|it\s+all))?|close(?:\s+(?:it|out))?|bail(?:\s+out)?|cut\s+(?:it|me|my\s+loss(?:es)?)|dump(?:\s+it)?|take\s+me\s+out|pull\s+(?:me\s+)?out)\s+(?:when|if|once|as\s+soon\s+as)\s+(?:(?:it|price|the\s+price)(?:'?s|\s+is|\s+goes|\s+gets|\s+hits|\s+reaches)?\s+)?(?:(?:to|at|by)\s+)?(?:-|(?:drops?|falls?|dips?|loses?|is\s+down|goes\s+down)\s+(?:by\s+)?-?)(\d+(?:\.\d+)?)\s*%/;
/**
 * THE SAME STOP, CONDITION FIRST. "buy $100 of sol, if it drops 10% sell it"
 * puts the "if" before the "sell", which SAID_STOP does not match, and the
 * grammar read the condition as one on the BUY: a limit buy 10% under the
 * market, $126, with no stop at all (street exam, 4 Dec 2026). Only a fall
 * followed by an exit verb is rewritten.
 */
const SAID_STOP_FIRST =
  /,?\s*\b(?:and\s+)?(?:if|when|once)\s+(?:it|price|the\s+price)\s+(?:drops?|falls?|dips?|goes\s+down|is\s+down|loses?)\s+(?:by\s+)?-?(\d+(?:\.\d+)?)\s*%\s*,?\s*(?:sell|exit|dump|close|get\s+(?:me\s+)?out)(?:\s+(?:it|everything|all|it\s+all|out))?\b(?!\s*\d)(?!\s+(?:half|a\s+third|a\s+quarter|the\s+rest))/;

function fixTypos(text: string): string {
  let out = text;
  for (const [from, to] of TYPOS) out = out.replace(from, to);
  if (/\b(buy|ape|grab|cop|long)\b/.test(out)) {
    out = out.replace(SAID_STOP, "stop at -$1%");
    out = out.replace(SAID_STOP_FIRST, " stop at -$1%");
  }
  return out;
}

function ok(intent: Intent, warnings: string[] = []): Compiled {
  return { version: INTENT_VERSION, intent, source: "grammar", warnings };
}

function refuse(
  reason: "outOfScope" | "notUnderstood" | "notBuilt",
  message: string,
): Compiled {
  return {
    version: INTENT_VERSION,
    intent: { kind: "refusal", reason, message },
    source: "grammar",
    warnings: [],
  };
}

/* ──────────────────────────── the ambiguity ────────────────────────────── */

/**
 * "Buy 500 solana" — $500 of SOL, or 500 SOL?
 *
 * Detected, not guessed. The test is structural: a buy with a bare number and
 * no unit marker. `$500` has a marker. `500 SOL worth of` has one. A naked
 * number has none, and both readings are ordinary things to say.
 *
 * Deliberately NOT resolved by plausibility — "500 SOL is $50,000 and you only
 * have $10,000, so they must have meant dollars" is the compiler exercising
 * judgement about the user's balance, which is exactly the line cipher does
 * not cross. CompileContext has no balance in it for this reason.
 */
function ambiguousSize(text: string, label?: string): Compiled | null {
  /*
   * "BUY FOR A HUNDRED SOL." Spoken, "for" and "four" are one sound, and the
   * sentence reads either way — $100 of SOL, or 100 (or 400) SOL. Found live:
   * the model read it as 100 SOL, $11,200 on a $10,000 account, and only the
   * cash check stopped it. A size after "for" with no unit is always asked.
   */
  const spoken = text.match(/\b(buy|sell)\s+for\s+([\d.,]+)\s+(?:of\s+)?([a-z][a-z0-9]{1,14})\b/);
  if (spoken) {
    const [, side, number, token] = spoken;
    const upper = resolveMarket(token)?.base ?? token.toUpperCase();
    return ok({
      kind: "clarify",
      question: `Do you mean $${number} worth of ${upper}, or ${number} ${upper}?`,
      options: [
        { label: `$${number} worth`, sentence: text.replace(spoken[0], `${side} $${number} of ${token}`) },
        { label: `${number} ${upper}`, sentence: text.replace(spoken[0], `${side} ${number} tokens of ${token}`) },
      ],
    });
  }

  const m = text.match(
    /\b(buy|sell)\s+(?:me\s+)?([\d.,]+)\s+(?:of\s+)?([a-z][a-z0-9]{1,14})\b/,
  );
  if (!m) return null;

  const [, side, number, token] = m;
  // A unit marker anywhere around the number settles it; only a naked number
  // is ambiguous.
  /* THE BUY'S OWN CLAUSE, not the sentence: "buy 5 sol and sell 30% at $100"
     has a % and a $ — both belong to the sell, and the 5 is still bare. */
  const clause = text.slice(m.index ?? 0).split(/,|;|\band\b|\bthen\b|\bonce\b/)[0];
  if (/[$%]/.test(clause) || /\b(worth|dollars?|usd|tokens?|coins?)\b/.test(clause)) return null;
  /*
   * KNOWN MEANS A MAJOR OR THE COIN ON SCREEN. Only the majors counted, so
   * with BONK open "buy 100 bonk" skipped the question and bought 100 BONK —
   * the same sentence that asks about SOL. A coin that is neither is a
   * different problem, and Sana says so in its own sentence.
   */
  const major = resolveMarket(token);
  if (!major && !namesToken(token, label)) return null;
  /*
   * "BUY 2 SOL" IS TWO SOL. A number written straight against the coin's
   * name, with no "of", is a count of coins — "buy 0.5 eth", "sell 1 sol",
   * "buy 500k catboy" (the user's call, 4 Dec 2026: the street exam asked
   * about every one of these). "buy 500 OF sol" still asks: "of" is how
   * people say an amount of money. So does a count of a major too large to
   * be one — 100 SOL or more is a dollar figure said without its sign more
   * often than it is a $14,000 order.
   */
  if (!/\bof\s*$/.test(text.slice(0, (m.index ?? 0) + m[0].length - token.length)) && !(major && Number(number.replace(/,/g, "")) >= 100)) {
    return null;
  }
  const upper = major?.base ?? (label ?? token).toUpperCase();
  return ok({
    kind: "clarify",
    question: `Do you mean $${number} worth of ${upper}, or ${number} ${upper}?`,
    options: [
      /*
       * THE WHOLE SENTENCE, with only the size rewritten. The options used to
       * be the buy alone — found live, 19 Sep 2026: "buy 5 solanas and sell
       * 30% at 100 and the rest at 95" asked "$5 or 5 SOL?", and picking an
       * answer bought 5 SOL with both sells gone. Answering a question must
       * never delete the rest of what was said.
       */
      { label: `$${number} worth`, sentence: text.replace(m[0], `${side} $${number} of ${token}`) },
      { label: `${number} ${upper}`, sentence: text.replace(m[0], `${side} ${number} tokens of ${token}`) },
    ],
  });
}

/* ───────────────────────────────── screen ──────────────────────────────── */

const SCREEN_METRIC: [RegExp, "return" | "volume" | "marketCap" | "price"][] = [
  [/\b(return|gain|up|pump|perform|mover|winner|loser|down|change)\w*\b/, "return"],
  [/\b(volume|traded|turnover)\w*\b/, "volume"],
  [/\b(market ?cap|mcap|biggest|largest)\b/, "marketCap"],
  [/\b(price|expensive|cheap)\w*\b/, "price"],
];

/** "worst", "biggest loser", "most down" — the bottom of the same list. */
const BOTTOM = /\b(worst|loser|losing|down|fell|dropped|bottom|cheapest|lowest|smallest)\b/;

function screen(text: string): Compiled | null {
  /*
   * A screen has to be ASKED FOR. "which", "what", "find", "show", "top" —
   * without one of these, "SOL is up today" is a statement and matching it
   * would answer a question nobody asked.
   */
  if (!/\b(which|what|find|show|list|top|best|worst|biggest|most|least)\b/.test(text)) {
    return null;
  }
  /*
   * About the market list, not about the user's own account.
   *
   * POSSESSIVES ONLY. The first version guarded on "me" as well, which killed
   * "show me the top 5 gainers" and "find me the best performer" — the two
   * most natural ways to ask for a screen. "me" is an indirect object here,
   * not ownership. "my" and "mine" are the words that mean the account.
   */
  if (/\b(my|mine)\b/.test(text) || /\bdo i\b/.test(text)) return null;
  /* "what's the price of sol" asks about ONE coin, not for a ranking of all
     of them. Without a ranking word it is a question (street exam, 4 Dec 2026). */
  if (/\b(price|market ?cap|mcap|volume)\s+(of|for|on)\b/.test(text) && !/\b(which|top|best|worst|biggest|most|least|gainers?|losers?)\b/.test(text)) return null;

  const metric = SCREEN_METRIC.find(([re]) => re.test(text))?.[1];
  if (!metric) return null;

  const limitMatch = text.match(/\btop\s+(\d{1,2})\b/) ?? text.match(/\b(\d{1,2})\s+(?:best|worst)\b/);
  const limit = Math.min(Number(limitMatch?.[1] ?? 1) || 1, 14);

  const warnings: string[] = [];
  /*
   * "Today" is not 24 hours, and cipher only has 24 hours.
   *
   * Answering the question we can answer and SAYING SO beats both silently
   * pretending a rolling window is a calendar day, and refusing a question
   * that is 95% answerable.
   */
  if (/\b(today|this hour|last hour|this week|right now)\b/.test(text)) {
    warnings.push("cipher measures one window — the last 24 hours. That is what this answers.");
  }

  return ok(
    { kind: "screen", metric, direction: BOTTOM.test(text) ? "bottom" : "top", limit },
    warnings,
  );
}

/* ───────────────────────────────── rules ───────────────────────────────── */

function rules(text: string): Compiled | null {
  /*
   * "CANCEL MY STOP" IS NOT "CANCEL EVERYTHING". One pattern answered both, so
   * asking to drop a stop loss also cancelled the target beside it and every
   * resting buy on every coin (found 14 Nov 2026). Naming one kind cancels
   * that kind; only "all", "every", or the general words cancel the lot.
   */
  const CANCEL = /\b(cancel|remove|delete)\b/;
  if (CANCEL.test(text) && !/\b(all|every|everything)\b/.test(text)) {
    const stop = /\b(stops?|stop ?loss(es)?|sl)\b/.test(text);
    const target = /\b(targets?|take ?profits?|tp)\b/.test(text);
    if (stop && !target) return ok({ kind: "rules", action: "cancelStops" });
    if (target && !stop) return ok({ kind: "rules", action: "cancelTargets" });
  }
  if (
    /\bcancel\s+(all|every|my)\b.*\b(rule|order|stop|exit|alert|target)s?\b/.test(text) ||
    /\b(cancel|remove|delete)\s+(everything|all)\b/.test(text)
  ) {
    return ok({ kind: "rules", action: "cancelAll" });
  }
  if (
    /\b(what|which|show|list)\b.*\b(rule|order|stop|exit|alert|armed|watching)s?\b/.test(text) ||
    /\bwhat('?s| is)\s+armed\b/.test(text)
  ) {
    return ok({ kind: "rules", action: "list" });
  }
  return null;
}

/* ───────────────────────────────── query ───────────────────────────────── */

const QUERY: [RegExp, "position" | "cash" | "equity" | "pnl" | "fills" | "market" | "fees"][] = [
  [/\b(position|holding|bag|how much .*(do i (hold|have|own)))\b/, "position"],
  [/\b(cash|usdc|balance|buying power|dry powder|how much .*(can i spend))\b/, "cash"],
  [/\b(equity|net worth|account value|total)\b/, "equity"],
  [/\b(p ?& ?l|pnl|profit|loss|up or down|made|lost|how am i doing)\b/, "pnl"],
  [/\b(fills?|trades?|history)\b/, "fills"],
  [/\b(fees?|commission|charged)\b/, "fees"],
  [/\b(price|market ?cap|mcap|volume|liquidity|24h?)\b/, "market"],
];

function query(text: string): Compiled | null {
  /* "whats my balance" has no apostrophe and "pnl" has no question word at
     all; both were refused as not understood (14 Nov 2026). A bare subject
     is only taken as a question when it is the WHOLE sentence, so "sell if my
     loss…" stays an order. */
  const bare = /^(my\s+)?(balance|cash|pnl|p ?& ?l|equity|fees|profit|fills|trades|history)\s*\??$/.test(text);
  if (!bare && !/\b(what|whats|what's|show|how|tell|am i|do i|give me|list)\b/.test(text)) return null;
  const subject = QUERY.find(([re]) => re.test(text))?.[1];
  if (!subject) return null;
  return ok({ kind: "query", subject });
}

/* ─────────────────────────────── navigate ──────────────────────────────── */

/*
 * Every chart size, longest phrase first so "15 minute" is not read as
 * "5 minute" and "12 hour" not as "2 hour". "1M" is a month and "1m" a
 * minute — the text is lowercased before it gets here, so a month is only
 * ever reached by words.
 */
const INTERVALS: Record<string, Interval> = {
  "1 second": "1s", "1s": "1s",
  "5 second": "5s", "5s": "5s",
  "10 second": "10s", "10s": "10s",
  "15 second": "15s", "15s": "15s",
  "30 second": "30s", "30s": "30s",
  "1 minute": "1m", "1m": "1m", minute: "1m",
  "3 minute": "3m", "3m": "3m",
  "5 minute": "5m", "5m": "5m",
  "15 minute": "15m", "15m": "15m",
  "30 minute": "30m", "30m": "30m",
  "45 minute": "45m", "45m": "45m",
  "1 hour": "1h", "1h": "1h", hourly: "1h", hour: "1h",
  "2 hour": "2h", "2h": "2h",
  "3 hour": "3h", "3h": "3h",
  "4 hour": "4h", "4h": "4h",
  "6 hour": "6h", "6h": "6h",
  "8 hour": "8h", "8h": "8h",
  "12 hour": "12h", "12h": "12h",
  "1 day": "1d", "1d": "1d", daily: "1d", day: "1d",
  "3 day": "3d", "3d": "3d",
  "1 week": "1w", "1w": "1w", weekly: "1w", week: "1w",
  "1 month": "1M", monthly: "1M", month: "1M",
};

/* Longest first, so the most specific phrase wins. */
const INTERVAL_WORDS = Object.keys(INTERVALS).sort((a, b) => b.length - a.length);

function navigate(text: string, ctx: CompileContext): Compiled | null {
  /* An order that mentions a day is not a request to change the chart:
     "dca 100 into sol every day" switched the chart to 1d (14 Nov 2026). */
  if (/\b(buy|sell|dca|ape|into|stop|target)\b/.test(text)) return null;
  const intent: NavigateIntent = { kind: "navigate" };

  const shown = text.match(
    /\b(?:show|open|go to|switch to|pull up|chart|look at)\s+(?:me\s+)?(?:the\s+)?([a-z][a-z0-9]{1,14})\b/,
  );
  const def = shown ? resolveMarket(shown[1]) : null;
  if (def) intent.symbol = def.symbol;

  for (const word of INTERVAL_WORDS) {
    if (new RegExp(`\\b${word.replace(/\s/g, "\\s")}s?\\b`).test(text)) {
      intent.interval = INTERVALS[word];
      break;
    }
  }

  if (/\balerts?\b/.test(text)) intent.panel = "alerts";
  else if (/\b(leader ?board|leaders)\b/.test(text)) intent.panel = "leaders";
  else if (/\bfeed\b/.test(text)) intent.panel = "feed";
  else if (/\b(tokens?|markets?|coins?)\b/.test(text) && /\b(show|open|go to)\b/.test(text)) {
    intent.panel = "tokens";
  }

  if (!intent.symbol && !intent.interval && !intent.panel) return null;
  // "show me SOL" while SOL is open is not nothing — it is a no-op the UI can
  // answer honestly, which is better than a refusal.
  if (intent.symbol === ctx.symbol && !intent.interval && !intent.panel) {
    return ok({ kind: "navigate", symbol: intent.symbol });
  }
  return ok(intent);
}

/* ────────────────────────────────── ui ─────────────────────────────────── */

const UI: [RegExp, "collapsePanel" | "expandPanel" | "splitBottom" | "splitRight" | "resetChart"][] = [
  [/\b(collapse|hide|close)\b.*\b(panel|sidebar|left)\b/, "collapsePanel"],
  [/\b(expand|show|open)\b.*\b(panel|sidebar|left)\b/, "expandPanel"],
  [/\bsplit\s+bottom\b/, "splitBottom"],
  [/\bsplit\s+right\b/, "splitRight"],
  [/\b(reset|fit|default)\b.*\bchart\b/, "resetChart"],
  [/\bzoom\s+(out|reset)\b/, "resetChart"],
];

function ui(text: string): Compiled | null {
  const action = UI.find(([re]) => re.test(text))?.[1];
  return action ? ok({ kind: "ui", action }) : null;
}

/* ─────────────────────────────── out of scope ──────────────────────────── */

/**
 * Things cipher will never do, named so the refusal can be specific.
 *
 * Saying "I can't search the web" is a different message from "I didn't
 * understand you", and the user learns the boundary from the first and
 * learns nothing from the second.
 */
const OUT_OF_SCOPE: [RegExp, string][] = [
  [/\b(weather|news|headline|tweet|twitter|reddit|telegram|google|search the web)\b/,
   "I only do what this terminal does. I can't search the web or read social feeds."],
  /*
   * An opinion is an opinion however it is phrased. "Is SOL going to pump"
   * and "what do you think of bonk" were refused for the WRONG reason —
   * "I didn't get that", which invites a rephrase of a question cipher will
   * never answer however it is put.
   */
  [/\b(should i|is it a good|will it|predict|forecast|moon|going to go|worth buying)\b/,
   "I don't give opinions on what to trade. Tell me what you want done and I'll do it."],
  [/\b(going to|gonna)\s+(pump|dump|moon|rug|run|crash|go\s+up|go\s+down)\b|\bwhat do you think\b|\bthoughts on\b|\byour take\b|\bis\s+\w+\s+a\s+(good|bad)\s+(buy|call|bet)\b/,
   "I don't call the market. Tell me what you want done and I'll do it."],
  /*
   * Moving money OUT is a different refusal from not understanding, and the
   * wallet/address/bank qualifier meant the plainest phrasing — "send $500 to
   * my friend" — missed it entirely.
   */
  [/\b(withdraw|deposit|send|transfer|pay|wire)\b.*\b(wallet|address|bank|friend|someone|him|her|them|to\s+\w+)\b/,
   "Funding and transfers aren't built yet. The account here is paper money."],
];

/**
 * Things cipher WILL do and cannot do yet.
 *
 * A different refusal from out-of-scope, and the difference is the whole
 * reason there are three reasons. "Short SOL with 5x leverage" came back as
 * "I didn't get that", which tells a user they typed it wrong — so they try
 * four more phrasings of a sentence that was perfectly clear. The honest
 * answer is that perps are phase 3.
 *
 * It also has to run BEFORE the order grammar, because "long sol 3x" parses
 * as a spot buy of a token called "long" and "close my short" sold a hundred
 * percent of a position in a coin named "short". Leverage silently becoming
 * spot is the worst outcome available here: same direction, wrong instrument,
 * and no liquidation price anywhere on the card.
 */
const NOT_BUILT: [RegExp, string][] = [
  [
    /\b(short|shorting|long)\b.*\b(\d+\s*x|leverage|lever|margin|perp|perpetual)\b|\b(\d+\s*x|leverage|margin|perp|perpetual)\b.*\b(short|shorting|long)\b|\b(perp|perpetual|funding rate|liquidation price|margin mode|isolated|cross margin)\b/,
    "Perps aren't built yet — no shorting, no leverage. Spot only for now, so I can buy or sell what you actually hold.",
  ],
  [
    /\bclose\s+my\s+(short|long)\s*$/,
    "Perps aren't built yet, so there's no short or long to close. Name the token and I'll sell the spot position — \"sell all my SOL\".",
  ],
];

function outOfScope(text: string): Compiled | null {
  const hit = OUT_OF_SCOPE.find(([re]) => re.test(text));
  if (hit) return refuse("outOfScope", hit[1]);
  const later = NOT_BUILT.find(([re]) => re.test(text));
  return later ? refuse("notBuilt", later[1]) : null;
}

/* ────────────────────────────── the missing verb ───────────────────────── */

/** Anything that already says which way the order goes. */
const HAS_SIDE = new RegExp(`\\b(?:${SIDES}|close|exit|short|long)\\b`);
/** A dollar size naming a token — "$100 of cash", "$1.5k of bonk". */
const SIZE_OF_TOKEN = /\$\s*[\d.,]+\s*[km]?\s+(?:of\s+|worth\s+of\s+)?[a-z][a-z0-9]{1,14}\b/;

/**
 * A sentence with a size and no verb, when only one direction is possible.
 *
 * Reported live, 24 Sep 2026: "$100 of cash stop at 10% target at 30%". The
 * exits read fine and the $100 did not, because nothing in it says "buy" —
 * so an order that a person would read without hesitating was refused.
 *
 * INFERRING A SIDE IS GUESSING, and guessing direction is the one mistake
 * cipher cannot make: buying when somebody meant to sell is not a near miss,
 * it is the opposite trade. So this fires in exactly one situation — when the
 * user holds NONE of the token. A sell needs the tokens (the user's rule, 19
 * Sep 2026), so with an empty position there is no second reading to choose
 * between. It is not a guess; it is the only thing the sentence can mean.
 *
 * Holding the token makes it genuinely ambiguous, and the sentence falls
 * through to be refused or asked about rather than resolved by a coin flip.
 */
function impliedBuy(text: string, ctx: CompileContext): string {
  if (HAS_SIDE.test(text)) return text;
  if (ctx.hasPosition) return text;
  if (!SIZE_OF_TOKEN.test(text)) return text;
  return `buy ${text}`;
}

/* ─────────────────────────── prices said as caps ───────────────────────── */

/**
 * A number said on the market-cap scale becomes the price it implies.
 *
 * A trader watching a memecoin says both scales and means both, usually
 * without noticing which one they used. Reported live, 24 Sep 2026:
 *
 *   "buy me $100 of CASH at 128.8 million and sell 70% at 128.7 million
 *    and 100% at 128.9 million"
 *
 * 128.8M is CASH's market cap to four figures. Read as a price against a $1
 * token it is 12,886,134,811% above the market, so cipher refused it four
 * times in one breath — once for the entry and once per exit — for a sentence
 * that was exactly right and said nothing wrong.
 *
 * HERE RATHER THAN IN validate.ts, because this is a READING and not a
 * judgement. The validator's job is to ask whether a price is sane; it cannot
 * do that until it knows which scale the price is on. Converting first means
 * every check downstream — the buy-stop rule, the ladder sums, the distance
 * warnings — sees the number the user actually meant.
 *
 * EVERY LEVEL OR NONE. A sentence mixes scales about as often as a person
 * mixes currencies mid-sentence, and converting some levels and not others
 * would silently reorder a ladder — turning a stop into a target by arithmetic
 * nobody asked for. So the scale is decided once for the whole sentence.
 */
function onCapScale(
  spec: OrderSpec | null,
  text: string,
  ctx: CompileContext,
): OrderSpec | null {
  if (!spec || !ctx.price || !ctx.cap) return spec;

  const token: RegistryToken = {
    mint: ctx.symbol,
    symbol: ctx.label ?? ctx.symbol,
    name: ctx.label ?? ctx.symbol,
    price: ctx.price,
    cap: ctx.cap,
    decimals: 9,
    verified: true,
  };

  /* Said out loud beats guessed. "at 3.4 million market cap" is unambiguous
     however far 3.4M sits from anything. */
  const stated = statedScale(text);
  if (stated === "price") return spec;

  const levels: number[] = [];
  if (spec.entry?.trigger?.kind === "priceAbsolute") levels.push(spec.entry.trigger.value);
  for (const x of spec.exits) {
    if (x.trigger.kind === "priceAbsolute") levels.push(x.trigger.value);
  }
  if (levels.length === 0) return spec;

  /* Unanimity, for the same reason the scale is decided once: a sentence where
     one number reads as a cap and another as a price is far likelier to be a
     typo than a genuine mix, and refusing beats converting half of it. */
  const reads = levels.map((v) => readScale(v, token, stated));
  if (!reads.every((r) => r.kind === "cap")) return spec;

  const convert = (v: number): number => {
    const r = readScale(v, token, stated);
    return r.kind === "cap" ? r.price : v;
  };

  if (spec.entry?.trigger?.kind === "priceAbsolute") {
    spec.entry.trigger = { kind: "priceAbsolute", value: convert(spec.entry.trigger.value) };
  }
  for (const x of spec.exits) {
    if (x.trigger.kind === "priceAbsolute") {
      x.trigger = { kind: "priceAbsolute", value: convert(x.trigger.value) };
    }
  }

  /* Said out loud on the readback, and recorded as a CONVERSION rather than a
     warning. A warning means part of the sentence was not acted on, and an
     order carrying one is refused; this was the bug that made the cap reading
     compile and then fail in production, because the guard saw 128.8M said
     and not in the order. */
  (spec.conversions ??= []).push({
    said: levels,
    note: `Read ${levels.map((v) => compactWords(v)).join(", ")} as market cap, not price.`,
  });
  return spec;
}

/* ──────────────────────────────── the router ───────────────────────────── */

/**
 * A sell that names no coin means the coin on screen.
 *
 * "sell everything", "sell half", "dump 25%" — the commonest things a trader
 * says about the position in front of them — had no token for the grammar to
 * hold on to, so the grammar gave up and the answer depended on the model
 * being reachable. The open market is named for them; the readback then says
 * the coin back, in full.
 */
function nameTheOpenCoin(text: string, ctx: CompileContext): string {
  const coin = ctx.label?.toLowerCase();
  if (!coin || !/^[a-z0-9]{2,15}$/.test(coin)) return text;
  const m = text.match(
    /^(?:(?:pls|please|yo|ok|okay|hey|sana|just)[\s,]+)*(sell|dump|offload|unload)\s+(everything|it all|all of it|all|half of it|half|a third|a quarter|\d+(?:\.\d+)?\s*%)(\s+of it)?(\s+.*)?$/,
  );
  if (!m) return text;
  const tail = m[4] ?? "";
  /* Only when what follows is a condition, never another coin's name. */
  if (tail && !/^\s+(at|@|when|if|once|after|above|below|now|please)\b/.test(tail)) return text;
  const size = /^(everything|it all|all of it|all)$/.test(m[2]) ? "all" : m[2].replace(/\s+of it$/, "");
  return `sell ${size === "all" ? "all my" : `${size} of my`} ${coin}${tail}`;
}

export function compile(raw: string, ctx: CompileContext): Compiled {
  /* "can you buy …" is asked, never done: see guards/can-you.ts. */
  const instruction = canYou(raw);
  if (instruction) {
    const read = bareStop(normaliseSpeech(instruction), compileSentence(instruction, ctx), ctx.price);
    return yesICan(raw, read) ?? read;
  }
  return bareStop(normaliseSpeech(raw), compileSentence(raw, ctx), ctx.price);
}

function compileSentence(raw: string, ctx: CompileContext): Compiled {
  const text = nameTheOpenCoin(spellOpenCoin(flatten(raw), ctx.label), ctx);
  if (!text) return refuse("notUnderstood", "Say what you want and I'll do it.");

  /*
   * Out of scope first.
   *
   * "Should I buy SOL?" contains "buy SOL", and letting the order grammar see
   * it would turn a question into a trade. Refusing an opinion is the safest
   * possible thing to get wrong; filling one is the worst.
   */
  const declined = outOfScope(text);
  if (declined) return declined;

  const unclear = ambiguousSize(text, ctx.label);
  if (unclear) return unclear;

  /*
   * Orders next, because they are the most specific thing here and every
   * other matcher is looser. "sell half at 2x" mentions a size and a market
   * and would be caught by three of the matchers below.
   */
  /*
   * The user's words, rewritten into the grammar's — "+15%" into "target at
   * 15%", "panic buy SOL for $300" into "buy $300 of sol". Everything after
   * this line reads the rewrite, including the templates of any question,
   * so an answer recompiles the sentence the parse actually saw.
   */
  const said = rephrase(impliedBuy(text, ctx), ctx);
  const parsed = onCapScale(parseWithGrammar(said.text), said.text, ctx);
  const spec = parsed && heldSell(parsed, ctx.label);
  if (spec && said.conversions.length) (spec.conversions ??= []).push(...said.conversions);
  const order = said.text;

  /*
   * A BUY WITH NO SIZE, INSIDE A LONGER ORDER — "buy sol and stop at -10% and
   * target $130". The parse kept the stop and target and dropped the buy, so
   * they would have armed on whatever was already held. Ask how much, and put
   * the answer INTO the whole sentence: the stop and target are part of the
   * same order and must survive the question (the user's rule, 19 Sep 2026).
   */
  const sizeless = order.match(/\bbuy\s+(?:me\s+)?(?:some\s+)?(the\s+dip|[a-z][a-z0-9]{1,14})\b/);
  /* "buy the dip", "buy it", "buy when…" name no coin: the one on screen. */
  const which = sizeless && /^(the\s+dip|the|it|this|that|in|at|when|if|once|now|more|some|and|then)$/.test(sizeless[1]) ? "this" : sizeless?.[1];
  if (spec && !spec.entry && sizeless && which && spec.exits.length > 0) {
    return ok({
      kind: "clarify",
      question: `How much ${(which === "this" ? (ctx.label ?? "of it") : which).toUpperCase()} do you want to buy?`,
      options: [],
      fill: {
        template: order.replace(sizeless[0], `buy {} of ${which}${which === "this" && !/^(the\s+dip|it|this|that|more|some)$/.test(sizeless[1]) ? ` ${sizeless[1]}` : ""}`),
        expects: "size",
        example: "$500",
      },
    });
  }
  /*
   * A DOLLAR AMOUNT THE PARSE DID NOT USE means the grammar read HALF the
   * sentence. "put ten bucks in and cut me if it drops ten percent" matched
   * the stop, dropped the buy, and came back as exits on a position nobody
   * holds. Handing the whole sentence to the model is right; answering the
   * half the grammar understood is not.
   */
  /* "Used" means it became an amount OR a price. The first version counted
     only amounts, so "sell half at $250" — whose $250 is the target — was
     refused as half-read. */
  const used = new Set<number>(
    (spec?.exits ?? []).flatMap((x) => [
      ...(x.amount.kind === "usd" ? [x.amount.value] : []),
      ...(x.trigger.kind === "priceAbsolute" ? [x.trigger.value] : []),
    ]),
  );
  const lostMoney =
    spec !== null &&
    !spec.entry &&
    [...order.matchAll(/\$\s*([\d.,]+)/g)].some((m) => !used.has(Number(m[1].replace(/,/g, ""))));
  if (spec && !lostMoney) {
    /* A parse can succeed and still be wrong: a stated condition with no price
       becomes `trigger: null`, which fills NOW. Ask rather than trade. */
    const noPrice = askForMissingTrigger(order, spec);
    if (noPrice) return noPrice;
    /* Said, and not armable without a number nobody gave — "with a trailing
       stop", "scale out at +10% and +25%". Asked, never filled in. */
    const open = leftOpen(order);
    if (open) {
      return ok({
        kind: "clarify",
        question: open.question,
        options: [],
        ...(open.template && open.expects
          ? { fill: { template: open.template, expects: open.expects, example: "20%" } }
          : {}),
      });
    }
    /*
     * Anything the sentence asked for that the spec does not carry, said out
     * loud on the readback. A dropped modifier is a warning rather than a
     * refusal: the buy is still wanted, the tip just did not take.
     */
    return ok({ kind: "order", spec }, [...spec.warnings, ...unconsumed(order, spec)]);
  }

  for (const matcher of [rules, screen, query, ui]) {
    const hit = matcher(text);
    if (hit) return hit;
  }

  const nav = navigate(text, ctx);
  if (nav) return nav;

  /*
   * LAST, deliberately. `askForMissing` recognises order-shaped sentences by
   * their verbs, and "close" opens a position in one vocabulary and shuts a
   * panel in another — so "close the panel" would ask how much panel to sell
   * if this ran any earlier. Everything with a better claim on the sentence
   * has already had it.
   */
  const incomplete = askForMissing(order);
  if (incomplete) return incomplete;

  return refuse(
    "notUnderstood",
    'I didn\'t get that. Try "buy $250 of SOL", "stop at -20%", "what\'s my P&L", or "which token is up the most".',
  );
}
