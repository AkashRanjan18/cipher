"use client";

import { useEffect, useRef, useState } from "react";
import { fetchLiveAccount, liveSwap, type LiveAccount } from "@/lib/live/client";
import { LiveMount } from "@/components/live/live-mount";
import { SAY_EVENT, sayOf, takeSay } from "@/lib/social/say";
import { baseSymbol, mintFor } from "@/lib/chain/markets";
import { newId, resolve as resolveTrigger } from "@cipher/shared";
import type { Compiled, CompileContext, ExitRule, Intent, Interval, OrderSpec } from "@cipher/shared";
import { freezeAmount } from "@/lib/triggers/execute";
import { compile } from "@/lib/compiler/compile";
import { compileWithModel } from "@/lib/compiler/model";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchPreview, COSTLY_PCT } from "./use-trade-preview";
import { choose, needsModel, ORDERS_ONLY } from "@/lib/compiler/choose";
import { logPrompt } from "@/lib/compiler/log";
import { resolveMarket, marketOf, namesToken, type Major } from "@/lib/market";
import { validateOrder, blocks } from "@/lib/compiler/validate";
import { readback, type ReadbackLine } from "@/lib/compiler/readback";
import { usePaperAccount } from "@/lib/account/store";
import { useTriggers } from "@/lib/triggers/store";
import { useSpeech } from "@/lib/voice/use-speech";
import { normaliseSpeech } from "@/lib/voice/normalise";
import { useRegistry } from "@/lib/market/use-registry";
import { correctSentence, nearest, type RegistryToken } from "@/lib/market/registry";
import { resolveQty, allInPrice, fillPrice, feeForAccount,
  positionOf,
  heldMints,
} from "@/lib/account/paper";
import { usd, money, compactUsd, pct, compactNumbers } from "@/lib/format";
import { equity, unrealised } from "@/lib/account/paper";

/**
 * Sana — the conversational bar along the bottom.
 *
 * Parrot's shape, with one substitution that matters: it drives the REAL
 * compiler in lib/compiler, not the regex Parrot shipped. So an order card
 * here is the same OrderSpec and the same readback that would arm a rule,
 * rather than a mock that agrees with itself.
 *
 * The consequence is that Sana refuses more than Parrot's version did. The
 * grammar returns null rather than half-parsing, because a partial readback
 * looks plausible and gets approved — and approving a misread order is the
 * one failure this product cannot have.
 */

/** Words that mean a share of the position, accepted as a typed answer. */
const SIZE_WORDS = /^(all|all of it|everything|the rest|rest|half|a half|third|a third|quarter|a quarter)$/;

/**
 * Does this reply answer the question, or start a new one?
 *
 * Narrow on purpose. The cost of a false positive is a sentence folded into a
 * trade it was not part of, so a reply only counts when it looks like nothing
 * BUT a value: a bare number, optionally signed, optionally with a currency or
 * percent marker, or one of the words above. Everything else — including
 * "actually make it 500" — goes back through the router as a fresh sentence.
 */
function isAnswer(text: string, expects: "price" | "percent" | "size"): boolean {
  const t = text.trim().toLowerCase().replace(/[.!]$/, "");
  if (t.length > 24) return false;
  if (expects === "size" && SIZE_WORDS.test(t)) return true;
  return /^[-+]?\s*\$?\s*[\d,]+(?:\.\d+)?\s*[km%]?$/.test(t);
}

/**
 * The reply, in a form the grammar accepts.
 *
 * Measured against the parser rather than guessed: "stop at 20" is a REFUSAL
 * and "stop at 20%" is a drawdown, so a percent answer that arrives bare has
 * to gain its sign before it goes back in. A price is happy either way, and
 * keeps the dollar mark only because the readback reads better with it.
 */
function normaliseAnswer(text: string, expects: "price" | "percent" | "size"): string {
  const t = text.trim().toLowerCase().replace(/[.!]$/, "");
  if (expects === "size" && SIZE_WORDS.test(t)) return t === "rest" ? "the rest" : t;
  if (expects === "percent") return /%/.test(t) ? t : `${t}%`;
  if (expects === "price") return /^\$/.test(t) ? t : `$${t.replace(/^\+/, "")}`;
  /* A size that is a number: dollars unless they marked it a percentage. */
  return /%/.test(t) || /^\$/.test(t) ? t : `$${t}`;
}

interface Turn {
  id: number;
  mine: boolean;
  text: string;
  /** Present when the sentence compiled into an order. */
  lines?: ReadbackLine[];
  /** The spec behind those lines, so approving can execute the exact thing shown. */
  spec?: OrderSpec;
  /** Non-blocking notes from the validator. Shown on the card, never hidden. */
  warnings?: string[];
  /**
   * An ambiguity, with the sentence rewritten each way.
   *
   * Picking one re-runs the whole compiler on that sentence rather than
   * patching a half-parsed spec — see ClarifyIntent for why that matters.
   */
  choices?: { label: string; sentence: string }[];
  /** A placeholder while the model is being asked. Replaced by the answer. */
  thinking?: boolean;
  /** A question whose answer is a value the user types, not one of N choices. */
  fill?: { template: string; expects: "price" | "percent" | "size"; example: string };
  /** Set once the user has answered the card, so it stops asking. */
  resolved?: string;
}

/*
 * Only commands that do something real.
 *
 * /copy, /flock and /squawk are gone. /flock answered with invented people —
 * "Chart Goblins is up $182K this week, three of your flock are long SOL" —
 * and /copy name-checked users who do not exist. Flocks and squawks were
 * already deleted on instruction as fabricated social proof; these three were
 * the leftovers that escaped. /squawk had no handler at all, so it was a menu
 * item that did nothing. Copy trading is not a feature cipher is offering.
 */
const COMMANDS: [string, string][] = [
  ["/buy", "Buy any token"],
  ["/sell", "Sell part or all of a position"],
  ["/help", "What Sana understands"],
];


/** Marks a run() result as a refusal: shown alone, never with an order summary. */
const FAILED = "\u0000";

/** Every percentage in a set of exits, fixed against a token quantity. */
/** Is this waiting sell a stop loss (fires as the price falls) or a target? */
function isStopRule(r: { trigger: ExitRule["trigger"]; entryPrice: number | null }): boolean {
  const t = r.trigger;
  if (t.kind === "drawdownFromEntry" || t.kind === "trailingStop") return true;
  if (t.kind === "priceMultiple") return t.value < 1;
  if (t.kind === "priceAbsolute") {
    return t.direction ? t.direction === "below" : r.entryPrice !== null && t.value < r.entryPrice;
  }
  return false;
}

function frozen(exits: ExitRule[], basisQty: number): ExitRule[] {
  return exits.map((x) => ({ ...x, amount: freezeAmount(x.amount, basisQty) }));
}

export function Sana({
  price,
  market = "SOL",
  symbol,
  interval,
  majors,
  depthUsd = null,
  onNavigate,
  onUi,
  onCollapse,
}: {
  price: number | undefined;
  /** The open market, so the chip names what a prompt would actually trade. */
  market?: string;
  /**
   * The market's id, e.g. "SOLUSDT".
   *
   * Separate from `market` because that one is a LABEL — "SOL" is what the
   * chip says — and a rule armed against a label would be watching a market
   * the engine has never heard of.
   */
  symbol: string;
  /** The interval on screen, so "zoom out" has a reference point. */
  interval: Interval;
  /** Every market's live numbers, so a screening question can be answered. */
  majors: Major[];
  /** Book depth, so a sentence's fill is priced the same way the ticket's is. */
  depthUsd?: number | null;
  /**
   * Change what the terminal is looking at.
   *
   * Sana cannot do this itself — the market, the interval and the panel are
   * the terminal's state, and a component cannot set its parent's. Passing
   * the callbacks down is what makes "show me BTC on the daily" a sentence
   * that works rather than a sentence that gets a polite refusal.
   */
  onNavigate?: (to: { symbol?: string; interval?: Interval; panel?: string }) => void;
  onUi?: (action: string) => void;
  /**
   * Fold the bar away.
   *
   * Owned by the terminal, not by Sana, because collapsing changes the LAYOUT
   * AROUND the bar — the chart panel grows into the space it leaves — and a
   * component cannot resize its own sibling.
   */
  onCollapse?: () => void;
}) {
  const { account, trade } = usePaperAccount();
  const liveToken = useLiveToken();
  const { armExits, armEntry, armed, cancelRule, server } = useTriggers();
  /* The prop is named `price`; aliased so the answer helpers read plainly. */
  const livePrice = price;
  /*
   * What the market is quoted IN.
   *
   * Binance pairs quote in USDT. On Solana everything routes through SOL —
   * except SOL, which cannot be quoted in itself: the label read "SOL/SOL".
   */
  const quote =
    symbol.endsWith("USDT") ? "USDT" : market.toUpperCase() === "SOL" ? "USDC" : "SOL";

  /*
   * THE OPEN MARKET'S MINT, and the position in it.
   *
   * Every read below used `account.sol` — the account's only asset — which was
   * correct exactly as long as there was only one. Sana now talks about the
   * market on screen: "you have no BONK to set an exit on" is about BONK, and
   * "sell half" is half of BONK.
   *
   * Null for a Binance major, which has a chart and no market behind it.
   */
  const mint = mintFor(symbol);
  const lastSentence = useRef("");
  /*
   * REAL MONEY, for the people the server lists and nobody else. `live.live`
   * is the server's answer, never a client setting: the routes check again,
   * so a browser that lied here would only get refused later.
   */
  const [live, setLive] = useState<LiveAccount>({ live: false });
  const refreshLive = useRef(() => {});
  refreshLive.current = () => {
    void liveToken().then((t) => (t ? fetchLiveAccount(t) : { live: false })).then(setLive);
  };
  useEffect(() => {
    refreshLive.current();
  }, [server]);
  const held = mint ? positionOf(account, mint) : { qty: 0, costBasis: 0 };
  /* The in-flight model request, so a new sentence can abandon the old one. */
  const pending = useRef<AbortController | null>(null);
  /*
   * The question Sana is currently waiting on an answer to, if any.
   *
   * A ref rather than state because `handle` must stay referentially stable,
   * and a stable callback that reads state reads the value from the render
   * that built it — the trap already documented against `trade()`. Nothing
   * renders from this either; the card carries its own copy for the input.
   */
  const pendingFill = useRef<Turn["fill"] | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  /*
   * The next turn's id — a REF, not a module variable. It was `let nextId = 0`
   * at module scope, and Fast Refresh re-runs the module on every edit while
   * keeping this component's state: the counter went back to 0 with turns 0
   * and 1 still on screen, and the next message was a second key `1`. A ref
   * lives and resets with the conversation it numbers.
   */
  const turnId = useRef(0);
  const [input, setInput] = useState("");
  const [slashOpen, setSlashOpen] = useState(false);

  /*
   * The registry, and the token the chart is currently on.
   *
   * `symbol` is the mint and `market` is the label, so the mint is tried
   * first — it is the only identifier that cannot be squatted. The label is
   * the fallback for markets whose mint is not in the file yet.
   */
  const registry = useRegistry();
  const openToken: RegistryToken | null =
    registry.find((t) => t.mint === symbol) ?? nearest(market, registry)?.token ?? null;

  /** What a spoken name was corrected to, shown under the bar until it is sent. */
  const [heardAs, setHeardAs] = useState<{ from: string; to: string } | null>(null);
  /** A real token that is not the one on screen — a market to open, not to trade. */
  const [elsewhere, setElsewhere] = useState<RegistryToken | null>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  /** The whole bar, so an outside click can be told from an inside one. */
  const shellRef = useRef<HTMLDivElement>(null);
  /** Whether the conversation is showing. The input bar stays. */
  const [open, setOpen] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  /*
   * "Use this order" from the feed or a profile (lib/social/say.ts): the
   * sentence goes in the bar and waits. It is deliberately NOT sent — see that
   * file for why a stranger's sentence must never be a one-click trade.
   */
  useEffect(() => {
    const take = () => {
      const say = takeSay();
      if (!say) return;
      setInput(say.sentence);
      setOpen(true);
      inputRef.current?.focus();
    };
    const onSay = (e: Event) => {
      if (sayOf(e)) take();
    };
    window.addEventListener(SAY_EVENT, onSay);
    /* One may have been said before this bar existed — see takeSay. */
    take();
    return () => window.removeEventListener(SAY_EVENT, onSay);
  }, []);

  /**
   * Dictation submits itself.
   *
   * User's call, 13 Sep 2026: "they just speak the prompt, and the shit
   * happens". It used to drop the transcript into the box and wait for Enter,
   * which was the right shape when an approval card came next and is the wrong
   * one now that a clear sentence executes.
   *
   * THE RISK IS REAL AND WORTH NAMING. Speech recognition does not fail by
   * producing nonsense — it fails by producing a confident, well-formed
   * sentence that says something else. "Buy five hundred" and "buy five
   * thousand" are one vowel apart and both parse. What stands between that and
   * a wrong trade is validate.ts and nothing else, so the transcript is shown
   * as the user's own turn before the result, and the receipt names the size
   * that actually traded.
   */
  const speech = useSpeech(
    (heard) => {
      const said = heard.trim();
      if (!said) return;

      /*
       * A SPOKEN ORDER LANDS IN THE BAR, IT DOES NOT EXECUTE. The user's rule,
       * 23 Sep 2026: "before pressing Enter he could see what we have
       * written. Once he presses Enter, the trade gets taken."
       *
       * This used to call handle() directly, so a recogniser's guess became a
       * live order with nothing on screen in between. It is also the entire
       * safety argument for the correction below — snapping a misheard name
       * to the coin on screen is only defensible because the corrected
       * sentence is read before it runs.
       */
      /*
       * NUMBERS AS NUMBERS, IN THE BAR. The user's rule, 24 Sep 2026: "$" for
       * dollars, K for thousands, M for millions, and everything else in
       * digits.
       *
       * normaliseSpeech already did all of this — it turns "five dollars" into
       * "$5" and "zero point zero zero three eight" into "0.0038" — but it ran
       * inside compile(), so the COMPILER saw the digits and the BAR still
       * showed the words. The person checking the sentence before they send it
       * was reading the one version nobody had cleaned up.
       *
       * Then compacted, because "3400000" is not how anybody says or checks a
       * market cap. The compiler reads "3.4M" straight back — which is why
       * normalise.ts had to learn to expand millions first, or the round trip
       * would have quietly dropped the number it just prettified.
       */
      const fixed = correctSentence(compactNumbers(normaliseSpeech(said)), openToken, registry);
      setInput(fixed.text);
      setHeardAs(fixed.changed);
      setElsewhere(fixed.elsewhere);
      inputRef.current?.focus();
    },
    /*
     * What to listen for: the coin on screen first, because it is the one a
     * trader is overwhelmingly likely to name, then the majors. Without this
     * the recogniser hears "buy five hundred of bonk" as "bank" — tested on
     * real audio, and the fix was one keyterm.
     *
     * cipher: held positions and the trending list belong here too; they are
     * the next most likely names. Left out only because resolving a held mint
     * to its ticker is a lookup this component does not have in hand yet.
     */
    () => [market, ...majors.map((m) => m.symbol)].filter(Boolean),
  );

  /*
   * A REF, not the object itself.
   *
   * The push-to-talk listener is bound once, on an empty dependency list, so
   * anything it closes over is frozen at the first render — it would read
   * `listening: false` forever and reopen the microphone on every keyup. The
   * same trap that made `trade()` write every order to a browser nobody reads.
   * State drives rendering; a listener bound once reads a ref.
   */
  const speechRef = useRef(speech);
  speechRef.current = speech;

  // Newest turn should be visible without scrolling for it.
  useEffect(() => {
    streamRef.current?.scrollTo({ top: streamRef.current.scrollHeight });
  }, [turns]);

  /*
   * "/" focuses the bar. HOLD CONTROL TO TALK.
   *
   * The user's call, 24 Sep 2026, and the model is Wispr Flow: hold a key,
   * speak, let go, and the words are there. Releasing is the signal — exact
   * and instant, and it replaces a silence detector that cost 1.8s on every
   * sentence and still had to guess whether a pause was the end of a thought.
   * Then ONE Enter sends it; the release already ended the recording.
   *
   * CONTROL RATHER THAN A LETTER, and the difference is not cosmetic. "S"
   * could only work while nothing was focused, because holding it inside the
   * bar has to type "sssss" — so speaking required clicking away first, and
   * the second order of a session needed the mouse. A modifier types nothing,
   * so this works everywhere including mid-sentence in the bar.
   *
   * THE PRICE IS THAT CONTROL BEGINS EVERY SHORTCUT. Ctrl+C, Ctrl+R, Ctrl+V
   * all start by holding exactly this key, and a microphone that opens on the
   * first half of "copy" is worse than no shortcut. So a second key arriving
   * while the microphone is open means the intent was never to speak: the clip
   * is CANCELLED, not transcribed. Nothing is sent, nothing is charged for,
   * nothing lands in the bar.
   *
   * `e.repeat` is the one that bites — holding a key fires keydown over and
   * over, and without it the microphone reopens forty times a second.
   */
  useEffect(() => {
    /** Control on every platform, and ⌘ on a Mac where it is the same gesture. */
    const isTalkKey = (e: KeyboardEvent) => e.key === "Control" || e.key === "Meta";

    function onKeyDown(e: KeyboardEvent) {
      if (isTalkKey(e)) {
        if (e.repeat || e.altKey || e.shiftKey) return;
        if (!speechRef.current.listening && !speechRef.current.transcribing) {
          speechRef.current.start();
        }
        return;
      }

      /*
       * ANY OTHER KEY WHILE THE MICROPHONE IS OPEN IS A SHORTCUT. The user is
       * pressing Ctrl+something, not talking, and the recording so far is not
       * a sentence anybody meant to say.
       */
      if (speechRef.current.listening) {
        speechRef.current.cancel();
        return;
      }

      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || el?.isContentEditable) return;
      if (e.key === "/") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }

    function onKeyUp(e: KeyboardEvent) {
      if (!isTalkKey(e)) return;
      if (speechRef.current.listening) speechRef.current.stop();
    }

    /*
     * ALT-TAB NEVER SENDS A KEYUP. Switching window or tab while holding
     * Control leaves the browser believing the key is still down, so the
     * microphone would stay open until the sixty-second cap — recording a
     * room the user has walked away from. Losing focus ends it.
     */
    function onBlur() {
      if (speechRef.current.listening) speechRef.current.cancel();
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  function push(t: Omit<Turn, "id">) {
    /* Taken OUTSIDE the updater: React may run an updater more than once,
       and a side effect inside one is how two turns end up sharing an id. */
    const id = turnId.current++;
    setTurns((prev) => [...prev, { ...t, id }]);
  }

  function handle(raw: string) {
    const text = raw.trim();
    if (!text) return;
    /* The words behind the order being handled, for the cost question below:
       "Buy anyway" answers with this exact sentence, so nothing is lost. */
    lastSentence.current = text;
    // Anything the user says reopens the stream — otherwise the reply lands
    // in a collapsed panel and looks like nothing happened.
    setOpen(true);

    /*
     * IS THIS AN ANSWER TO THE LAST QUESTION, OR A NEW INSTRUCTION?
     *
     * When Sana has asked "how much SOL?", the next thing typed is almost
     * always the answer — and "$500" on its own is not a sentence any grammar
     * can do anything with, so without this it comes back as "I didn't get
     * that" one keystroke after cipher asked the question itself.
     *
     * The test is deliberately narrow: it has to LOOK like a value, and it has
     * to be short. "What's my P&L" typed straight after a question is a new
     * instruction and is treated as one, which is why this checks the shape of
     * the reply rather than assuming anything that follows a question answers
     * it. Getting that wrong would fold a query into a trade.
     *
     * A REF, not state. This is read inside a callback that must stay
     * referentially stable, and reading state from one captures the value from
     * the render that created it — the trap that made `trade()` write every
     * order to a browser nobody reads.
     */
    /*
     * ONE CONTEXT FOR EVERY PATH THROUGH THIS FUNCTION.
     *
     * The answer-to-a-question branch below built its own, and it was thinner:
     * no price, no label, no held quantity — and after the market-cap reading
     * landed, no cap either. So the SAME sentence compiled differently
     * depending on whether it was typed or given as an answer, and the answer
     * path was the one missing the numbers every scale decision depends on.
     */
    const ctx: CompileContext = {
      symbol,
      label: market,
      interval,
      hasPosition: held.qty > 0,
      price: price ?? undefined,
      /*
       * The cap, so a number said on that scale is read on it. From the
       * registry, the only place both figures sit together and agree. Without
       * it "buy CASH at 128.8 million" — CASH's market cap to four figures —
       * is read against a $1 price and refused four times in one breath as an
       * order 12,886,134,811% above the market.
       */
      cap: openToken?.cap ?? undefined,
      heldQty: held.qty,
    };

    const awaiting = pendingFill.current;
    if (awaiting && isAnswer(text, awaiting.expects)) {
      pendingFill.current = null;
      /* The card stops asking and records what it was told, the same way an
         approved order card records that it was approved. */
      setTurns((prev) =>
        prev.map((t) => (t.fill && !t.resolved ? { ...t, resolved: text } : t)),
      );
      push({ mine: true, text });
      /* The template is completed and the WHOLE SENTENCE is compiled again,
         through the same grammar, validation and readback as anything typed
         by hand. Nothing patches a half-built spec with a value. */
      const sentence = awaiting.template.replace("{}", normaliseAnswer(text, awaiting.expects));
      dispatch(compile(sentence, ctx));
      return;
    }
    pendingFill.current = null;

    /*
     * A new instruction supersedes an unanswered old one.
     *
     * Otherwise "Yep, do it" stays live on a card from ten minutes and four
     * sentences ago. Approving it would execute against the CURRENT price an
     * intent the user formed at a different one — the readback they approved
     * describes a trade that no longer exists.
     *
     * Superseded rather than deleted: the card stays visible with its outcome
     * written on it, which is how every other resolution here works.
     */
    setTurns((prev) =>
      prev.map((t) =>
        (t.spec || t.choices || t.fill) && !t.resolved
          ? { ...t, resolved: "Superseded — you asked for something else." }
          : t,
      ),
    );

    push({ mine: true, text });

    const low = text.toLowerCase();

    if (low === "/help" || low === "help") {
      push({
        mine: false,
        text:
          "Type it the way you'd say it — \"buy $500 of SOL, sell a third at 2x, stop the rest at -50%\". " +
          "If it's clear, it happens straight away and you get a receipt of exactly what was done. " +
          "If something's missing, I'll ask for it. " +
          "I refuse rather than guess: if I only half-understood, you get nothing instead of a plausible-looking order.",
      });
      return;
    }

    /*
     * EVERYTHING ELSE GOES TO THE ROUTER, and the router always answers.
     *
     * Sana used to call the order grammar directly, which meant the prompt bar
     * could do exactly one thing — place trades — and every other sentence a
     * person might reasonably type came back as "I didn't understand". The
     * router returns a closed Intent instead, so a question, a screen, a
     * navigation and a refusal are all first-class here rather than failures
     * of the order parser.
     *
     * The switch has no default branch on purpose. Adding a capability to the
     * union stops this file compiling until it is handled, which is the point
     * of the union existing at all.
     */
    const compiled = compile(text.replace(/^\/(buy|sell)\s*/i, "$1 "), ctx);

    /*
     * THE MODEL READS EVERY ORDER. The user's call for the MVP, 19 Sep 2026.
     *
     * The grammar read "a target price of one twenty dollars" as $21 and
     * dropped "stop loss of -10%" — confidently, so the model was never
     * asked. Now anything order-shaped goes to the model first, and the
     * grammar is the fallback when the model cannot answer. What the grammar
     * answers on its own (account questions, navigation, its size question)
     * never costs a model call. See lib/compiler/choose.ts for every rule.
     */
    if (needsModel(compiled)) {
      void askModel(text, ctx, compiled);
      return;
    }

    dispatch(compiled);
  }

  /**
   * The slow path, with something on screen while it runs.
   *
   * A pending turn goes up immediately and is replaced by the answer. Without
   * it the bar looks like it swallowed the sentence for two seconds, and the
   * reflex is to press enter again — which, for a product where enter can
   * eventually mean a trade, is a habit not to teach.
   */
  async function askModel(text: string, ctx: CompileContext, grammar: Compiled) {
    /* A new sentence abandons the old request. Two answers arriving out of
       order would resolve the wrong turn. */
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;

    const id = turnId.current++;
    setTurns((prev) => [...prev, { id, mine: false, text: "Reading your order…", thinking: true }]);

    const answer = await compileWithModel(text, ctx, controller.signal, await liveToken());
    if (controller.signal.aborted) return;

    setTurns((prev) => prev.filter((t) => t.id !== id));
    dispatch(choose(grammar, answer.unavailable ? null : answer, text));
  }

  function dispatch(compiled: Compiled) {
    const intent = compiled.intent;

    /*
     * EVERY SENTENCE IS LOGGED, except an order — that one waits for its
     * outcome below, because "compiled into a buy" and "the buy happened" are
     * different facts and only the second one is worth counting.
     */
    if (intent.kind !== "order") {
      logPrompt(
        lastSentence.current,
        compiled,
        intent.kind === "refusal" ? "refused" : intent.kind === "clarify" ? "asked" : "executed",
        { market: symbol },
      );
    }

    switch (intent.kind) {
      case "refusal":
        /* Out of scope is ONE fixed sentence whoever refused it. The
           grammar's own wording ("I don't call the market…") was still an
           answer, and the rule is to deny, not to converse. */
        push({ mine: false, text: intent.reason === "outOfScope" ? ORDERS_ONLY : intent.message });
        return;

      case "clarify":
        /* Remembered so the next thing typed can be read as the answer. Only
           one question is ever live: a second one replaces the first, because
           answering a question two sentences old is how a number lands in the
           wrong order. */
        pendingFill.current = intent.fill ?? null;
        push({
          mine: false,
          text: intent.question,
          choices: intent.options.length ? intent.options : undefined,
          fill: intent.fill,
        });
        return;

      case "query":
        push({ mine: false, text: answerQuery(intent.subject) });
        return;

      case "screen":
        push({
          mine: false,
          text: answerScreen(intent.metric, intent.direction, intent.limit),
          warnings: compiled.warnings.length ? compiled.warnings : undefined,
        });
        return;

      case "rules":
        push({ mine: false, text: answerRules(intent.action) });
        return;

      case "navigate": {
        if (!onNavigate) {
          push({ mine: false, text: "I can't move the terminal from here." });
          return;
        }
        onNavigate({ symbol: intent.symbol, interval: intent.interval, panel: intent.panel });
        const parts = [
          intent.symbol ? marketOf(intent.symbol).base : null,
          intent.interval ? `${intent.interval} candles` : null,
          intent.panel ? `the ${intent.panel} panel` : null,
        ].filter(Boolean);
        push({ mine: false, text: `Showing ${parts.join(", ")}.` });
        return;
      }

      case "ui":
        if (!onUi) {
          push({ mine: false, text: "I can't change the layout from here." });
          return;
        }
        onUi(intent.action);
        push({ mine: false, text: "Done." });
        return;

      case "order":
        break; // handled below — it is the only one that can move money
    }

    const spec = (intent as Extract<Intent, { kind: "order" }>).spec;

    /*
     * THE TOKEN IN THE SENTENCE MUST BE THE MARKET ON SCREEN.
     *
     * This was a live bug and a bad one: nothing checked, so "buy $500 of
     * BONK" while SOL was open bought SOL. Execution used the loaded price
     * and never looked at what the user had actually named.
     *
     * Three outcomes, and they are deliberately different sentences — "I do
     * not know that token" and "I know it and cannot trade it here" are
     * different problems with different fixes.
     */
    /*
     * THE COIN ON SCREEN, BY ITS OWN NAME, FIRST. Only the three majors were
     * ever resolvable, so with BONK open, "buy $50 of bonk" answered "I don't
     * know bonk". Plurals count: "six solanas" is SOL.
     */
    const openName = resolveMarket(market)?.name;
    if (spec.entry && namesToken(spec.entry.token, market, openName)) {
      spec.entry.mint = symbol;
    } else if (spec.entry) {
      const named = resolveMarket(spec.entry.token);
      if (!named) {
        push({
          mine: false,
          text: `I don't know "${spec.entry.token}". Pick it from the list on the left and I'll trade whatever is open.`,
        });
        return;
      }
      if (named.base.toUpperCase() !== market.toUpperCase()) {
        push({
          mine: false,
          text: `You asked for ${named.base} and ${market} is open. Switch markets first — I won't trade one thing while you're looking at another.`,
        });
        return;
      }

      /*
       * Resolved, so record it. Otherwise the validator keeps warning "I have
       * not resolved solana to a specific token" on a card where we have just
       * proved that we have.
       *
       * The field is named `mint` for the Solana leg. On a centralised pair
       * there is no mint, and the venue's own symbol IS the identity — it is
       * what the exchange guarantees and what the URL is keyed on. When the
       * Solana leg lands this becomes a real mint address from a verified
       * list, and the symbol goes back to being a display string.
       */
      spec.entry.mint = named.symbol;
    }

    /*
     * VALIDATE, THEN DO IT. No approval step.
     *
     * User's call, 13 Sep 2026, twice and explicitly: a clear instruction
     * executes. Type it and it happens. This overrides the "no rule arms
     * without an approved readback" non-negotiable, and the override is
     * recorded in CLAUDE.md rather than left as something only this file knows.
     *
     * What replaces the approval is a sharper boundary:
     *
     *   an ERROR   means the instruction is wrong. Refuse, say why, do nothing.
     *   a WARNING  means it is unusual, not wrong. Do it, and say so afterwards.
     *   AMBIGUITY  never reaches here — clarify caught it upstream.
     *
     * So the readback is not gone; it stopped being a question and became a
     * receipt. The user still sees exactly what happened in their own terms,
     * which is what the readback was always for — the click was only ever the
     * cheapest way to be sure they had seen it.
     */
    /*
     * REAL MONEY TAKES ITS OWN PATH, before anything reads the paper ledger.
     * Every check below is about paper cash and paper holdings, which say
     * nothing about what is in the wallet; the server reads the chain and
     * does the refusing (lib/live/gate.ts).
     */
    if (live.live) {
      const said = lastSentence.current;
      void runLive(spec, said).then((outcome) => {
        const refused = outcome.startsWith(FAILED);
        push({ mine: false, text: refused ? outcome.slice(FAILED.length) : outcome });
        logPrompt(said, compiled, refused ? "failed" : "executed", { market: symbol });
      });
      return;
    }

    const problems = validateOrder(spec, {
      cashUsd: account.usdc,
      position: held.qty,
      price: price ?? null,
      /*
       * A BUY ALREADY RESTING IN THIS MARKET counts as a position for exits.
       *
       * Exits said in the same sentence as a buy have always been allowed
       * against a holding that does not exist yet — they bind to the fill.
       * Exits said a moment later were refused, and it is the same order
       * either way. Reported live, 23 Sep 2026: a resting buy went in, and
       * the next sentence amending its ladder came back "You have nothing to
       * sell in this market."
       *
       * Matched on the MINT, not the label: the rule was armed with whatever
       * `symbol` is here, and comparing against the chip would let a buy
       * resting on another market answer for this one.
       */
      restingBuy: armed.some((r) => r.market === symbol && r.side === "buy"),
    });

    if (blocks(problems)) {
      const why = problems
        .filter((p) => p.severity === "error")
        .map((p) => p.message)
        .join(" ");
      push({ mine: false, text: why });
      /* A sentence the VALIDATOR stopped, which is a different lesson from one
         the parser could not read: it parsed fine and the order was wrong. */
      logPrompt(lastSentence.current, compiled, "refused", { market: symbol });
      return;
    }

    /* Conversions go on the receipt with the warnings. "Read 128.8M as market
       cap" is what makes a $0.9997 price on the card make sense — a
       conversion nobody mentions is one nobody can catch. */
    const warnings = [
      ...(spec.conversions ?? []).map((c) => c.note).filter(Boolean),
      ...problems.map((p) => p.message),
    ];
    /*
     * The order goes out, and the receipt follows it.
     *
     * run() is async now that the ledger can be a network away. Nothing is
     * pushed until it resolves: a receipt rendered before the fill lands would
     * be describing a trade that might still be refused.
     */
    /* A refused order shows only its reason — no order summary under it,
       because nothing was placed (found live: "AFTER nothing" under a
       refusal). run() marks a failure with the FAILED prefix. */
    const said = lastSentence.current;
    void costCheck(spec, said).then((go) => {
      if (!go) return;
      /* "Anyway" is the answer to the cost warning, and warned means
         decided: the trade goes through at what the pool gives, without
         cipher's slippage limit refusing it a second time (the user's call,
         28 Sep 2026). */
      void run(spec, /\banyway\b/i.test(said), said).then((outcome) => {
        const refused = outcome.startsWith(FAILED);
        if (refused) push({ mine: false, text: outcome.slice(FAILED.length) });
        else push({ mine: false, text: outcome, lines: readback(spec), warnings });
        /* The log learns the TRUTH, not the parse: an order that compiled
           perfectly and then found no route is a different lesson from one
           that filled. Logged after the fact for exactly that reason. */
        logPrompt(said, compiled, refused ? "failed" : "executed", { market: symbol });
      });
    });
  }

  /**
   * THE PRICE OF THE SIZE, BEFORE IT IS PAID.
   *
   * A market trade is quoted both ways first (lib/chain/preview.ts). If it
   * would lose 2% or more to the pool, Sana asks instead of trading — the fomo
   * case, "$500 … ending up with only $468", said before the money moves
   * rather than discovered after. An ordinary trade passes straight through;
   * the check is one request, and a failed check never blocks a trade.
   *
   * AMBIGUITY -> ASK is the CLAUDE.md boundary, and "did you mean to pay 6%
   * for this size?" is exactly that. "Buy anyway" answers with the user's own
   * sentence plus "anyway", which skips this — so the answer cannot lose the
   * stop or target that came with the order.
   */
  async function costCheck(spec: OrderSpec, said: string): Promise<boolean> {
    const entry = spec.entry;
    if (!entry || entry.trigger || !mint || !price) return true;
    if (/\banyway\b/i.test(said)) return true;

    const buyingNow = entry.side === "buy";
    const qty = resolveQty(entry.amount, entry.side, account, mint, price);
    if (qty === null || !(qty > 0)) return true;
    /* At fillPrice, as the trade itself does (place.ts): the dollars that
       reach the pool after cipher's fee, to the cent. */
    const size = buyingNow ? qty * fillPrice(price, "buy") : qty;
    const p = await fetchPreview(mint, entry.side, size);
    if (!p || p.costPct <= COSTLY_PCT) return true;

    /* Every dollar accounted for, the same split as the ticket: cipher's fee
       first, then what the pool takes at this size. */
    const fee = feeForAccount(account, buyingNow ? size : size * price, mint);
    const pool = `${usd(Math.max(0, (buyingNow ? size : size * price) - p.worthNowUsd))} to the pool (${p.costPct.toFixed(1)}%)`;
    const question = buyingNow
      ? `That gets you ≈ ${money(p.worthNowUsd)} of ${market} right now: ${money(fee)} cipher fee, ${pool} — the pool is thin for that size. Buy anyway, or wait for a better price?`
      : `That sells for ≈ ${money(Math.max(0, p.out - fee))} into your cash after ${money(fee)} cipher fee; ${pool} — the pool is thin for that size. Sell anyway, or wait for a better price?`;
    /* Waiting means a limit one percent the right side of the market, and it
       is only offered when there are no exits in the sentence: a rewritten
       sentence would drop them, and a question must never do that. */
    const wait = Number((price * (buyingNow ? 0.99 : 1.01)).toPrecision(6));
    const options = [
      { label: buyingNow ? "Buy anyway" : "Sell anyway", sentence: `${said} anyway` },
      ...(spec.exits.length === 0 && entry.amount.kind !== "percentOfPosition"
        ? [
            {
              label: `Wait for ${usd(wait)}`,
              sentence:
                entry.amount.kind === "usd"
                  ? `${entry.side} $${entry.amount.value} of ${market} at $${wait}`
                  : `${entry.side} ${entry.amount.value} tokens of ${market} at $${wait}`,
            },
          ]
        : []),
    ];
    pendingFill.current = null;
    push({ mine: false, text: question, choices: options });
    return false;
  }

  /**
   * Carry out an order that has already been validated.
   *
   * Returns the sentence that goes above the receipt. Three shapes, and they
   * are genuinely different operations rather than one with flags:
   *
   *   a resting entry   nothing trades. The engine watches for the price.
   *   an entry now      fills, then binds its exits to what it actually paid.
   *   exits only        binds to the position already held.
   */
  /**
   * A real swap, signed by the person's own wallet.
   *
   * MARKET ORDERS ONLY. A stop or a limit needs something that can sign
   * while the tab is closed, and nothing can yet — so a sentence that asks
   * for one is refused WHOLE. Buying now and quietly dropping the stop
   * would be the bug this product exists not to have.
   */
  async function runLive(spec: OrderSpec, sentence: string): Promise<string> {
    const entry = spec.entry;
    if (!entry || entry.trigger || spec.exits.length > 0) {
      return (
        `${FAILED}With real money I can buy or sell right now, and nothing else yet. ` +
        `Stops, targets and limits are not live, so I did nothing. Say just the buy or the sell.`
      );
    }
    if (!mint) return `${FAILED}${market} can't be traded on cipher.`;
    const r = await liveSwap({
      mint,
      label: market,
      side: entry.side,
      amount: entry.amount,
      slippageBps: entry.slippageBps,
      said: sentence.slice(0, 280),
      token: await liveToken(),
    });
    refreshLive.current();
    if (r.kind === "refused") return `${FAILED}${r.message}`;
    if (r.kind === "unknown") return `${FAILED}${r.message}`;
    const qty = r.outQty.toLocaleString("en-US", { maximumFractionDigits: 6 });
    const fee = r.feeUsd > 0 ? ` Fee ${money(r.feeUsd)}.` : "";
    return entry.side === "buy"
      ? `Bought ${qty} ${market} for ${money(r.usd)} of SOL.${fee} Real money. solscan.io/tx/${r.signature}`
      : `Sold ${market} worth ${money(r.usd)} for ${qty} SOL.${fee} Real money. solscan.io/tx/${r.signature}`;
  }

  async function run(spec: OrderSpec, acceptedCost = false, sentence = ""): Promise<string> {
    const entry = spec.entry;

    /* ── exits against a position already held ── */
    if (!entry) {
      if (spec.exits.length === 0) return "Nothing to do.";
      if (held.qty <= 0) return `${FAILED}You have no ${market} to set a stop loss or target on.`;
      /*
       * AWAITED, not fired and forgotten.
       *
       * This used to announce "2 exits are armed" the instant the request left
       * the browser. True while the engine was in this tab; a guess once it
       * moved to a server. Telling someone their stop is set when the write
       * failed is the worst sentence this product can say.
       */
      /* "30% of the SOL I own" is 30% of what is owned NOW, fixed as a
         number of tokens — see freezeAmount in lib/triggers/execute.ts. */
      /*
       * AN EXIT ON A POSITION ALREADY HELD IS MEASURED AGAINST THE PRICE NOW.
       *
       * The position's entry is still the reference for "2x" and "-10%", but
       * which side of the market a PRICE sits on is a fact about this moment.
       * And nothing set here may fire the instant it is saved: "stop at -10%"
       * on a position already down 15% would sell everything on the next
       * tick, which is a sale nobody asked for in those words. That is said,
       * not done.
       */
      if (!price) return `${FAILED}No live price right now, so nothing was placed. Try again in a moment.`;
      /* What the sentence CALLED it. A "stop loss" above the market, or a
         "target" below it, is a slip of the finger — and placed as said it
         would be the opposite order. It is refused, with both numbers. */
      const saysStop = /\b(stop|stop-?loss|sl)\b/i.test(sentence);
      const saysTarget = /\b(target|tp|take ?profit)\b/i.test(sentence);
      if (saysStop !== saysTarget) {
        for (const x of spec.exits) {
          if (x.trigger.kind !== "priceAbsolute") continue;
          const v = x.trigger.value;
          if (saysStop && v >= price) {
            return `${FAILED}A stop loss has to be below the price: ${market} is at ${usd(price)} and you said ${usd(v)}. I didn't set it.`;
          }
          if (saysTarget && v <= price) {
            return `${FAILED}A target has to be above the price: ${market} is at ${usd(price)} and you said ${usd(v)}. I didn't set it.`;
          }
        }
      }
      const exits = frozen(spec.exits, held.qty).map((x) =>
        x.trigger.kind === "priceAbsolute"
          ? { ...x, trigger: { ...x.trigger, direction: x.trigger.value > price ? ("above" as const) : ("below" as const) } }
          : x,
      );
      for (const x of exits) {
        const r = resolveTrigger(x.trigger, held.costBasis, Date.now());
        if (r.kind !== "price") continue;
        if (r.direction === "above" ? price >= r.at : price <= r.at) {
          return (
            `${FAILED}That would sell right away: ${market} is at ${usd(price)} and that level is ${usd(r.at)}` +
            (x.trigger.kind === "priceAbsolute" ? "" : `, measured from your entry at ${usd(held.costBasis)}`) +
            `. I didn't set it. Say a price on the other side of the market, or say "sell" to get out now.`
          );
        }
      }
      const ok = await armExits({
        rules: exits,
        market: symbol,
        entryPrice: held.costBasis,
      });
      if (!ok) return `${FAILED}I couldn't save that order. Nothing was placed — try again.`;
      /*
       * "MOVE my stop to 108" replaces the old one. It used to add a second
       * stop beside the first, so moving a stop DOWN did nothing: the old,
       * higher one still fired. The old ones go only after the new one is
       * saved, so the position is never left without either.
       */
      let moved = "";
      if (saysStop !== saysTarget && /\b(move|change|update|raise|lower|shift|tighten|loosen|adjust|replace)\b/i.test(sentence)) {
        const fresh = new Set(exits.map((x) => x.id));
        const old = armed.filter(
          (r) => r.market === symbol && r.side === "sell" && !fresh.has(r.id) && isStopRule(r) === saysStop,
        );
        for (const r of old) cancelRule(r.id);
        if (old.length > 0) moved = ` The old ${saysStop ? "stop loss" : "target"} is cancelled.`;
      }
      return armedLine(spec.exits.length, held.costBasis) + moved;
    }

    /* ── a resting limit order ── */
    if (entry.trigger) {
      if (!price) return `${FAILED}No live price right now, so nothing was placed. Try again in a moment.`;
      /*
       * The ENTRY becomes the rule, and its exits wait for it.
       *
       * The exits are armed unbound in the same breath: "buy at $95, sell half
       * at 2x" means 2x of ninety-five, and that is not knowable until the buy
       * fills. The runner binds them the moment it does.
       */
      const entryId = newId("e");
      const armed = await armEntry({
        rule: {
          id: entryId,
          trigger: entry.trigger,
          /* A resting SELL is sized against the holding today; a resting buy
             has no holding to be a percentage of. */
          amount: entry.side === "sell" ? freezeAmount(entry.amount, held.qty) : entry.amount,
        },
        market: symbol,
        referencePrice: price,
        side: entry.side,
      });
      if (!armed) return `${FAILED}I couldn't save that order. Nothing was placed — try again.`;
      const at = usd((entry.trigger as { value: number }).value);
      /* parentId, so THIS entry's fill binds these exits and no other's. */
      if (spec.exits.length > 0) {
        /* Checked, like the fill-now path below. This was ignored, so a failed
           save still said "then arm the exits" — and the order would fill with
           no stop behind it while the receipt claimed one. */
        const exitsOk = await armExits({ rules: spec.exits, market: symbol, parentId: entryId });
        if (!exitsOk) {
          return (
            `Resting: I'll ${entry.side} when ${market} reaches ${at}. But I could NOT save the ` +
            `${spec.exits.length === 1 ? "exit" : "exits"}, so it would fill unprotected. Set them again, or cancel the order.`
          );
        }
      }
      return (
        `Resting. I'll ${entry.side} when ${market} reaches ${at}` +
        (spec.exits.length ? `, then place the ${spec.exits.length === 1 ? "exit" : "exits"}.` : ".") +
        " Nothing has traded yet."
      );
    }

    /* ── fill now ── */
    if (!price) return `${FAILED}No live price right now, so nothing was bought or sold.`;

    if (!mint) return `${FAILED}${market} can't be traded on cipher.`;

    const qty = resolveQty(entry.amount, entry.side, account, mint, price);
    if (qty === null) {
      return `I can't turn "${entry.amount.kind}" into a ${entry.side} size. Nothing happened.`;
    }

    /*
     * The sentence's OWN slippage, not a default. grammar.ts has always parsed
     * "max 3% slippage" into the spec, and an earlier version of this call
     * threw it away — the one differentiator the product is built on,
     * understood correctly and then discarded on the way to the fill.
     */
    const r = await trade({
      mint,
      symbol: market,
      side: entry.side,
      qty,
      mark: price,
      source: "sana",
      /* The words that placed it — what the social feed shows beside the
         trade. "anyway" is the answer to a cost question, not the order. */
      squawk: sentence.replace(/\s*\banyway\b\s*$/i, "").slice(0, 280),
      depthUsd,
      /* Omitted once the user has seen the cost and said "anyway". */
      slippageBps: acceptedCost ? undefined : entry.slippageBps,
    });
    if ("refusal" in r) return `${FAILED}Not placed. ${r.refusal}`;

    /*
     * Bound to the ALL-IN price, not the mark.
     *
     * allInPrice folds the spread and the commission into a single per-unit
     * number, which is what the user actually paid. Binding to the mark would
     * put every stop slightly too high and every take-profit slightly too low
     * — small, systematic, and in the direction that costs them money.
     */
    const filledAt = allInPrice(r.fill);
    const filled = `${entry.side === "buy" ? "Bought" : "Sold"} ${r.fill.qty.toFixed(4)} ${market} at ${usd(filledAt)}.`;

    if (spec.exits.length === 0) return filled;

    /*
     * The FILL already happened, so it is reported either way.
     *
     * If arming then fails, the user is in a position with no protection, and
     * that is precisely the moment to say so loudly rather than to report a
     * clean success.
     */
    /* Sized on what THIS buy delivered — "once bought, sell 100% at $100"
       means the tokens just bought, not whatever else happens to be held. */
    const armedOk = await armExits({
      rules: frozen(spec.exits, r.fill.qty),
      market: symbol,
      entryPrice: filledAt,
      /*
       * The FILL as the parent, so the Positions card can tell a target set
       * with the buy from a sell limit set later — the user's own distinction.
       * Harmless to the engine: parentId is only ever matched against rule
       * ids when a resting buy fills, and a fill id ("f…") is never one.
       */
      parentId: r.fill.id,
    });
    return armedOk
      ? `${filled} ${armedLine(spec.exits.length, filledAt)}`
      : `${filled} But I could NOT place the ${spec.exits.length === 1 ? "exit" : "exits"} — you are holding this unprotected. Try setting them again.`;
  }

  /*
   * Clicking away collapses the conversation.
   *
   * The stream grows all session and then sits over the chart, and the chart
   * is what the user came for. Collapsing is not the same as clearing —
   * everything is still there, and typing brings it straight back.
   */
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (shellRef.current?.contains(e.target as Node)) return;
      /*
       * EXCEPT when the LAST thing said is an unanswered question.
       *
       * Orders no longer wait for anything — they execute — so the only live
       * decision left is a clarify. Hiding one on a stray click is ambiguous
       * in the worst way: the user cannot tell whether it was cancelled or is
       * still sitting there.
       *
       * The LAST one, not any one. Checking the whole history meant a single
       * unanswered question ten messages ago blocked collapsing for the rest
       * of the session.
       */
      const last = turns[turns.length - 1];
      if (last?.choices && !last.resolved) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, turns]);

  function resolve(id: number, answer: string) {
    setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, resolved: answer } : t)));
  }

  /*
   * ANSWERS, not lookups.
   *
   * Every one of these reads state the client ALREADY holds — the account, the
   * poll that feeds the left panel, the engine's own rules. None of them may
   * trigger a fetch, which is the rule that makes a question free: a user can
   * ask a hundred and it costs nothing. If a question needs data cipher does
   * not have, it is a refusal, not a query.
   */
  function answerQuery(subject: string): string {
    const price = livePrice;
    switch (subject) {
      case "cash":
        if (live.live) {
          if (live.sol == null) return "I couldn't read your wallet just now.";
          const worth = live.solUsd ? ` (${money(live.sol * live.solUsd)})` : "";
          return `${live.sol.toFixed(4)} SOL${worth} in your wallet. Real money.`;
        }
        return `${money(account.usdc)} in cash.`;
      case "position": {
        /*
         * ABOUT THE OPEN MARKET, and then about everything else.
         *
         * "What's my position" used to have one answer because there was one
         * position. Now it leads with the market on screen and then says what
         * else is held, because omitting the rest would be a true sentence
         * that leaves a false impression.
         */
        const others = heldMints(account).filter((m) => m !== mint);
        const rest =
          others.length === 0
            ? ""
            : ` You also hold ${others.length} other ${others.length === 1 ? "coin" : "coins"}.`;
        if (held.qty <= 0) return `You're flat on ${market}.${rest}`;
        return (
          `${held.qty.toFixed(4)} ${market}, average cost ${usd(held.costBasis)}` +
          (price ? `, worth ${usd(held.qty * price)} now.` : ".") +
          rest
        );
      }
      case "equity": {
        const marks: Record<string, number> = mint && price ? { [mint]: price } : {};
        const unpriced = heldMints(account).filter((m) => marks[m] === undefined);
        /* Says what it could NOT mark rather than quietly leaving it out. A
           total that silently omits half the holdings is a wrong total. */
        const caveat =
          unpriced.length === 0
            ? ""
            : ` ${unpriced.length} holding${unpriced.length === 1 ? "" : "s"} not marked — no live price here.`;
        return `${money(equity(account, marks))} all in, of which ${money(account.usdc)} is cash.${caveat}`;
      }
      case "pnl": {
        const open = price && mint ? unrealised(account, mint, price) : null;
        const booked = account.realisedUsd;
        const parts = [
          `Booked ${booked >= 0 ? "+" : "−"}${money(booked)}`,
          open === null ? null : `open ${open >= 0 ? "+" : "−"}${money(open)}`,
        ].filter(Boolean);
        return `${parts.join(", ")}. Fees paid: ${money(account.feesUsd)}.`;
      }
      case "fills": {
        if (account.fills.length === 0) return "No trades yet.";
        const recent = account.fills.slice(-3).reverse();
        return (
          `${account.fills.length} trade${account.fills.length === 1 ? "" : "s"}. Most recent: ` +
          recent
            .map((f) => `${f.side} ${f.qty.toFixed(4)} at ${usd(allInPrice(f))}`)
            .join("; ") +
          "."
        );
      }
      case "fees":
        return `${money(account.feesUsd)} in fees so far, on ${account.fills.length} trade${account.fills.length === 1 ? "" : "s"}.`;
      case "market": {
        const m = majors.find((x) => x.id === symbol);
        if (!m) return "I don't have this market's numbers yet.";
        return (
          `${market}: ${usd(m.priceUsd)}, ${pct(m.change24h)} over 24h` +
          (m.marketCap === null ? "." : `, ${compactUsd(m.marketCap)} cap.`)
        );
      }
      default:
        return "I don't have that.";
    }
  }

  /**
   * Rank the market list.
   *
   * Reads the same poll that fills the left panel, so the answer and the rows
   * can never disagree — which is the whole reason this is not a separate
   * fetch with its own idea of the price.
   */
  function answerScreen(
    metric: "return" | "volume" | "marketCap" | "price",
    direction: "top" | "bottom",
    limit: number,
  ): string {
    if (majors.length === 0) return "The market list hasn't loaded yet. Ask me again in a second.";

    /*
     * A missing market cap sorts last, never as zero.
     *
     * marketCap is nullable — the supply table does not cover every pair — and
     * treating null as 0 would put an unknown cap at the BOTTOM of "biggest"
     * and the TOP of "smallest", which is a confident wrong answer in one
     * direction and a confident wrong answer in the other.
     */
    const value = (m: Major) =>
      metric === "return" ? m.change24h
      : metric === "volume" ? m.volume24hUsd
      : metric === "marketCap" ? (m.marketCap ?? Number.NEGATIVE_INFINITY)
      : m.priceUsd;

    const sorted = [...majors].sort((a, b) =>
      direction === "top" ? value(b) - value(a) : value(a) - value(b),
    );

    const label = (m: Major) => {
      const base = marketOf(m.id).base;
      switch (metric) {
        case "return":
          return `${base} ${pct(m.change24h)}`;
        case "volume":
          return `${base} ${compactUsd(m.volume24hUsd)}`;
        case "marketCap":
          return `${base} ${m.marketCap === null ? "cap unknown" : compactUsd(m.marketCap)}`;
        case "price":
          return `${base} ${usd(m.priceUsd)}`;
      }
    };

    const head =
      metric === "return"
        ? direction === "top" ? "Up the most over 24h" : "Down the most over 24h"
        : metric === "volume" ? "Most traded over 24h"
        : metric === "marketCap" ? "Biggest by market cap"
        : direction === "top" ? "Highest price" : "Lowest price";

    return `${head}: ${sorted.slice(0, limit).map(label).join(", ")}.`;
  }

  /**
   * What the engine is watching, and how to stop it.
   *
   * cancelAll is deliberately blunt and deliberately immediate. The person
   * asking for it is not browsing — something is going wrong and they want out
   * of every rule at once. A confirmation step here would be the wrong kind of
   * caution: cancelling a rule can only ever prevent a trade, never cause one.
   */
  function answerRules(action: "list" | "cancelAll" | "cancelStops" | "cancelTargets"): string {
    if (action === "cancelAll") {
      if (armed.length === 0) return "There were no orders to cancel.";
      const n = armed.length;
      for (const r of armed) cancelRule(r.id);
      return `Cancelled ${n} order${n === 1 ? "" : "s"}. Nothing is watching the price now.`;
    }
    if (action === "cancelStops" || action === "cancelTargets") {
      /* One kind, on the coin on screen — and the reply says which, so
         nobody is left guessing what is still waiting. */
      const wantStop = action === "cancelStops";
      const name = wantStop ? "stop loss" : "target";
      const mine = armed.filter((r) => r.market === symbol && r.side === "sell" && isStopRule(r) === wantStop);
      if (mine.length === 0) return `There is no ${name} on ${market} to cancel.`;
      for (const r of mine) cancelRule(r.id);
      const left = armed.length - mine.length;
      return (
        `Cancelled ${mine.length} ${name}${mine.length === 1 ? "" : wantStop ? "es" : "s"} on ${market}. ` +
        (left > 0 ? `${left} other order${left === 1 ? " is" : "s are"} still waiting.` : "Nothing else is waiting.")
      );
    }
    if (armed.length === 0) return "No orders are waiting. Nothing is watching the price.";
    return (
      `${armed.length} waiting: ` +
      armed
        .map((r) => {
          const base = baseSymbol(r.market);
          const t = r.trigger;
          const when =
            t.kind === "priceMultiple" ? `at ${t.value}x`
            : t.kind === "priceAbsolute" ? `at ${usd(t.value)}`
            : t.kind === "drawdownFromEntry" ? `if ${base} falls ${t.percent}% from entry`
            : t.kind === "trailingStop" ? `${t.percent}% below the high`
            : "on a timer";
          const size =
            r.amount.kind === "percentOfPosition" ? `${r.amount.value}%`
            : r.amount.kind === "usd" ? `${money(r.amount.value)} of ${base}`
            : `${Number(r.amount.value.toPrecision(6))} ${base}`;
          return `${r.side} ${size} ${when}`;
        })
        .join("; ") +
      `. ${watchedBy()}`
    );
  }

  /**
   * WHO IS ACTUALLY WATCHING — and it is not always this tab.
   *
   * This said "they fire while this tab is open" unconditionally, which was
   * true for as long as the rules lived in a React ref and stopped being true
   * the moment the worker started firing them from Postgres. Signed in, a stop
   * survives the laptop being shut; signed out, it does not. Both are honest,
   * and saying the wrong one is worse than saying neither: a user who closes
   * the tab believing the stop is dead behaves differently from one who knows
   * it is live, and so does a user who believes the opposite.
   */
  function watchedBy(): string {
    return server
      ? "They fire on the server, whether or not this tab is open."
      : "They fire while this tab is open — sign in to have the server watch them.";
  }

  /** One sentence saying what is now watching, and the honest limit on it. */
  function armedLine(count: number, entryPrice: number): string {
    return (
      `${count === 1 ? "One exit is" : `${count} exits are`} set against ` +
      `${usd(entryPrice)} and watching. ${watchedBy()} ` +
      `Say "cancel my stops" to take them back.`
    );
  }

  return (
    <div
      ref={shellRef}
      onMouseDown={() => {
        /*
         * Open AND focus, on the same press.
         *
         * Opening the stream changes the bar's height, so the input moves out
         * from under the pointer between mousedown and mouseup and the click
         * never completes on it. The first click on a collapsed bar therefore
         * expanded it and focused nothing, and whatever the user typed next
         * went into the void — which, for a bar whose entire purpose is that
         * you type into it, is the worst first impression available.
         *
         * Focusing explicitly makes the press mean what it looks like it
         * means, regardless of what the layout does afterwards.
         */
        setOpen(true);
        inputRef.current?.focus();
      }}
      /*
       * Spans the chart column rather than a narrow strip inside it.
       *
       * It was max-w-2xl — 672px sitting in a column half again as wide, with
       * dead space either side and the readback cards wrapping inside a box
       * narrower than they needed. Capped at max-w-5xl rather than uncapped:
       * on a very wide monitor a command bar running the full span stops
       * reading as something you talk to and starts reading as a footer.
       */
      className="mx-auto flex w-full max-w-5xl shrink-0 flex-col rounded-2xl border border-line bg-panel px-3 pb-3"
    >
      {live.live && live.address ? <LiveMount address={live.address} /> : null}
      {/*
        * Collapsed, with history behind it.
        *
        * A panel that vanishes with no trace of itself reads as lost rather
        * than hidden. One line, the last thing said, and the whole thing comes
        * back on a click — so the collapse is obviously reversible without
        * having to discover that typing reopens it.
        */}
      {!open && turns.length > 0 && (
        <button
          onClick={() => setOpen(true)}
          className="flex items-center gap-2 overflow-hidden px-1 pb-2 pt-2.5 text-left transition-opacity hover:opacity-80"
        >
          <span className="shrink-0 rounded-full bg-raised px-1.5 py-px font-mono text-[9.5px] text-ash">
            {turns.length}
          </span>
          <span className="truncate font-sans text-[11.5px] text-mute">
            {turns[turns.length - 1].text}
          </span>
        </button>
      )}

      {open && turns.length > 0 && (
        <div
          ref={streamRef}
          aria-live="polite"
          className="flex max-h-[196px] flex-col gap-2.5 overflow-y-auto py-3"
        >
          {turns.map((t) =>
            t.mine ? (
              <p
                key={t.id}
                className="self-end rounded-2xl rounded-br-sm bg-raised px-3 py-1.5 font-sans text-[12.5px] text-champagne"
              >
                {t.text}
              </p>
            ) : (
              <div key={t.id} className="flex gap-2.5">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-[11px]">
                  🦜
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-sans text-[12.5px] leading-relaxed text-ash">
                    {t.text}
                  </p>

                  {/*
                    * An ambiguity, offered as the two sentences it could be.
                    *
                    * Picking one RE-RUNS the compiler on that sentence rather
                    * than patching a half-parsed spec, so the clarified order
                    * goes through the same grammar, validator and readback as
                    * anything typed by hand. It gets a readback card of its
                    * own; nothing here approves a trade.
                    */}
                  {t.choices && !t.resolved && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {t.choices.map((c) => (
                        <button
                          key={c.sentence}
                          onClick={() => {
                            setTurns((prev) =>
                              prev.map((x) => (x.id === t.id ? { ...x, resolved: c.label } : x)),
                            );
                            handle(c.sentence);
                          }}
                          className="rounded-lg border border-line bg-slate px-3 py-1.5 font-sans text-[12px] font-bold text-champagne transition-colors hover:border-accent hover:bg-raised"
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/*
                    * A question whose answer is a number has nothing to offer
                    * as a button, so it says what shape the answer takes and
                    * waits for the bar. Typing it there is the same path a
                    * choice takes: the template is completed and the finished
                    * sentence is compiled from scratch.
                    */}
                  {t.fill && !t.resolved && (
                    <p className="mt-2 font-sans text-[11.5px] text-ash">
                      Type it below — like{" "}
                      <span className="font-mono text-champagne">{t.fill.example}</span>.
                    </p>
                  )}

                  {t.lines && (
                    <div className="mt-2 rounded-xl border border-accent/40 bg-accent/10 p-3">
                      <dl className="flex flex-col gap-1">
                        {t.lines.map((l, i) => (
                          <div key={`${l.label}-${i}`} className="flex flex-wrap gap-x-3 font-mono text-[11.5px]">
                            <dt className="w-20 shrink-0 text-ash">{l.label}</dt>
                            <dd className="text-champagne">{l.value}</dd>
                            {l.note && <dd className="text-ash">— {l.note}</dd>}
                          </div>
                        ))}
                      </dl>

                      {/* Warnings sit between the order and the approve
                          button, on purpose. Below the button they would be
                          read after the decision; above the readback they
                          would be read before there is anything to apply them
                          to. */}
                      {t.warnings && t.warnings.length > 0 && !t.resolved && (
                        <ul className="mt-2.5 flex flex-col gap-1 border-t border-accent/20 pt-2">
                          {t.warnings.map((w) => (
                            <li
                              key={w}
                              className="flex gap-1.5 font-sans text-[11px] leading-snug text-ash"
                            >
                              <span aria-hidden className="shrink-0 text-accent">!</span>
                              {w}
                            </li>
                          ))}
                        </ul>
                      )}

                      {/*
                        * No buttons. The card is a receipt, not a request —
                        * by the time it renders, the order has happened.
                        */}
                      {t.resolved && (
                        <p className="mt-2.5 font-sans text-[11.5px] text-champagne">
                          {t.resolved}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}
        </div>
      )}

      <div className="relative">
        {slashOpen && (
          <div
            role="listbox"
            className="absolute bottom-full left-0 z-20 mb-1 w-full max-w-[440px] overflow-hidden rounded-xl border border-line bg-slate shadow-2xl"
          >
            {COMMANDS.filter(([c]) => c.startsWith(input.toLowerCase())).map(([c, d]) => (
              <button
                key={c}
                onClick={() => {
                  setInput(c + " ");
                  setSlashOpen(false);
                  inputRef.current?.focus();
                }}
                className="flex w-full items-baseline gap-3 px-3 py-2 text-left hover:bg-raised"
              >
                <code className="w-16 shrink-0 font-mono text-[11.5px] text-accent">{c}</code>
                <span className="font-sans text-[11.5px] text-ash">{d}</span>
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSlashOpen(false);
            handle(input);
            setInput("");
            /* The note describes the sentence that was in the bar. Once it has
               been sent it is describing nothing. */
            setHeardAs(null);
            setElsewhere(null);
            /* Focus STAYS in the bar. It used to blur here, because the
               push-to-talk key was "s" and a focused bar swallowed it — so
               speaking a second order meant clicking away first. Control is a
               modifier and types nothing, so holding it works with the bar
               focused, and keeping focus means the next order can be typed
               without reaching for the mouse either. */
          }}
          className="flex items-center gap-2.5 rounded-xl bg-champagne py-2 pl-3 pr-2 shadow-lg shadow-black/30 ring-1 ring-black/10 focus-within:ring-4 focus-within:ring-accent"
        >
          {/*
            * The quote asset, not a hardcoded one.
            *
            * This said "/USDT" for every market, which was true while the
            * list was fourteen Binance pairs and became false the moment the
            * panel listed Solana. A bonding-curve token quoted against SOL
            * was labelled NTDA/USDT — a pair that does not exist, printed in
            * the most confident place on the screen.
            */}
          <span className="shrink-0 rounded-lg bg-ink/10 px-2 py-1 font-mono text-[11px] text-ink/60">
            <b className="font-bold text-ink">{market}</b>/{quote}
          </span>
          <input
            ref={inputRef}
            value={
              /* WHILE SPEAKING, THE WORDS APPEAR AS THEY ARE SAID — settled
                 words first, then the ones Deepgram is still revising. That is
                 the point of streaming: the bar keeps up with the sentence
                 instead of staying blank until it is over. */
              speech.listening || speech.transcribing
                ? [speech.transcript, speech.interim].filter(Boolean).join(" ")
                : input
            }
            readOnly={speech.listening || speech.transcribing}
            onChange={(e) => {
              setInput(e.target.value);
              setSlashOpen(e.target.value.startsWith("/") && !e.target.value.includes(" "));
              /* Typing supersedes what was heard. The correction is only ever
                 a claim about a sentence the recogniser produced, and the
                 moment a person edits it the claim is stale. */
              setHeardAs(null);
              setElsewhere(null);
            }}
            onKeyDown={(e) => e.key === "Escape" && setSlashOpen(false)}
            placeholder={
              speech.transcribing
                ? "Transcribing…"
                : speech.listening
                  ? "Listening — let go of Ctrl when you're done"
                  : "Hold Ctrl and talk, or type — buy $500 of SOL and stop at 10%"
            }
            aria-label="Place a trade"
            className="min-w-0 flex-1 bg-transparent font-sans text-sm text-ink placeholder:text-ink/45 focus:outline-none"
          />

          {/* Hidden entirely in Firefox and on insecure origins rather than
              offered and then failing — a mic button that cannot work is a
              worse answer than no mic button. */}
          {speech.supported && (
            <button
              type="button"
              disabled={speech.transcribing}
              onClick={() => (speech.listening ? speech.stop() : speech.start())}
              aria-pressed={speech.listening}
              aria-label={speech.listening ? "Stop listening" : "Speak your order"}
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors ${
                speech.listening
                  ? "animate-pulse bg-down text-champagne"
                  : "text-ink/50 hover:bg-ink/10 hover:text-ink"
              }`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="9" y="2" width="6" height="11" rx="3" />
                <path d="M5 10a7 7 0 0 0 14 0M12 17v4" />
              </svg>
            </button>
          )}

          <span className="shrink-0 font-mono text-[10.5px] text-ink/40">⏎</span>
          <button
            type="submit"
            aria-label="Send to Sana"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink text-champagne hover:brightness-150"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8">
              <path d="M5 12h13M12 5.5l6.5 6.5-6.5 6.5" />
            </svg>
          </button>
        </form>
      </div>

      {speech.error && (
        <p className="mt-1.5 rounded-lg border border-down/40 bg-down/10 px-2.5 py-1.5 font-sans text-[11px] text-champagne">
          {speech.error}
        </p>
      )}

      {/*
        * WHO ANSWERED, AND HOW LONG IT TOOK.
        *
        * There is only one engine now, so this is not about telling them
        * apart — it is about being able to judge the one that is left. Voice
        * quality was argued about for weeks on the strength of an impression,
        * because two engines took turns and neither was named. A number under
        * the bar is the difference between "Deepgram is bad" as a feeling and
        * as a measurement, and it is the same reason the compiler has a
        * corpus.
        */}
      {speech.lastMs !== null && !speech.error && !speech.listening && (
        <p className="mt-1.5 px-2.5 font-sans text-[11px] text-mute">
          {/* Which path answered, and how long after release. "clip" means the
              socket failed and the recording was uploaded instead — a slow
              clip answer is the fallback working, not the stream being slow,
              and the two need telling apart. */}
          Deepgram nova-3 · {speech.lastPath === "clip" ? `clip — ${speech.lastFailure}` : "streamed"} ·{" "}
          {speech.lastMs < 1_000 ? `${speech.lastMs}ms` : `${(speech.lastMs / 1000).toFixed(1)}s`}
          {/* The split only when it is slow enough to be worth reading: a late
              socket and a slow flush are fixed by different things. */}
          {speech.lastSplit && speech.lastMs >= 700
            ? ` (socket ${speech.lastSplit.openMs}ms, last words ${speech.lastSplit.wordsMs}ms)`
            : ""}
        </p>
      )}

      {/*
        * What was heard, and what it was changed to.
        *
        * SHOWN, NOT ASSUMED. Snapping a misheard name to the coin on screen is
        * only defensible while the user can see it happen and can still edit
        * the sentence — so this line and the unsent bar above it ARE the
        * safety argument, not decoration. It clears the moment they type or
        * send.
        */}
      {heardAs && (
        <p className="mt-1.5 px-2.5 font-sans text-[11px] text-ash">
          Heard <span className="line-through opacity-60">{heardAs.from}</span> — reading it as{" "}
          <b className="text-accent">{heardAs.to}</b>, the market on screen. Edit it before you send.
        </p>
      )}

      {/* A real token that is not this chart. cipher will not switch the
          market out from under a sentence, so it says so and stops. */}
      {elsewhere && (
        <p className="mt-1.5 px-2.5 font-sans text-[11px] text-ash">
          That names <b className="text-champagne">{elsewhere.symbol}</b>, not {market}. Open its
          chart and say it again.
        </p>
      )}

      {/*
        * One word where two lines of hints used to be.
        *
        * The hints told a first-time user things a second-time user has to
        * read past forever, on the row closest to the thing they are trying to
        * look at. What belongs in that space is a way out of it.
        *
        * A word rather than a chevron: a glyph in the corner of a bar is
        * guessable at best, and this one does something people will want on
        * their first session.
        */}
      <div className="flex justify-center px-1 pt-2">
        <button
          onClick={onCollapse}
          aria-label="Close Sana"
          className="font-sans text-[10.5px] text-mute transition-colors hover:text-champagne"
        >
          Close
        </button>
      </div>
    </div>
  );
}

/**
 * Sana's mark: the bar, folded.
 *
 * Lives here because it is Sana's identity, but it is RENDERED by the terminal,
 * because where it sits is a layout decision — when the bar folds, the chart
 * panel grows into the space, and the mark floats over the boundary rather
 * than occupying a row of its own.
 *
 * The motion is three layers turning at different speeds. See .sana-ring and
 * friends in globals.css for why two counter-rotating gradients read as alive
 * where one reads as loading.
 */
export function SanaMark({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      aria-label="Open Sana"
      aria-expanded={false}
      title="Open Sana"
      className="relative h-6 w-6 rounded-full transition-transform hover:scale-110 active:scale-95"
    >
      {/* Outside the disc, so it reads as light coming off the orb rather than
          as another layer drawn on it. */}
      <span className="sana-glow pointer-events-none absolute -inset-1 rounded-full" />

      {/* overflow-hidden is what makes the blobs a sphere. They are far larger
          than the disc and drift past its edges; clipped, you only ever see
          colour moving inside a circle, never a blob with a shape. */}
      <span className="sana-orb pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        {/* PAINT ORDER IS THE DESIGN. These stack in DOM order, so violet
            goes down first as the backdrop and the cyan sits on top —
            reversed, the violet blankets the other two and the whole orb reads
            as one purple circle. */}
        <span className="sana-blob-c absolute inset-[-30%]" />
        <span className="sana-blob-b absolute inset-[-30%]" />
        <span className="sana-blob-a absolute inset-[-30%]" />
        {/* Above the blobs: the shading has to survive them drifting under it,
            or the sphere flattens every time a bright blob passes the rim. */}
        <span className="sana-shade absolute inset-0 rounded-full" />
      </span>
    </button>
  );
}
