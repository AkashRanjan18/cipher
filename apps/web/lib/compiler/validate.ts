import { compactWords } from "../format.ts";
import type { Amount, ExitRule, OrderSpec, Trigger } from "@cipher/shared";

/**
 * The safety layer.
 *
 * Every compiled order passes through here, from BOTH paths. The grammar can
 * produce nonsense as easily as a model can — it is a set of regexes, and a
 * regex that matches is not a regex that understood.
 *
 * Pure and offline. No account context is fetched here; it is passed in. That
 * is what makes the whole file testable without a browser, a wallet or a
 * network, and the money rules are exactly the rules that have to be testable.
 *
 * WHAT THIS IS NOT: it does not decide anything. It reports. The compiler
 * transcribes, this checks, the user approves, the executor acts — and keeping
 * those four separate is the reason cipher can say it never exercises
 * discretion on a user's behalf.
 */

export type Severity = "error" | "warning";

export interface Problem {
  severity: Severity;
  /**
   * Which part of the order. The readback renders line by line, so the UI can
   * mark the offending line rather than dumping a list at the bottom where it
   * is not obviously attached to anything.
   */
  at: "entry" | "slippage" | "token" | "exits" | `exit:${string}`;
  /** Shown verbatim. Say what is wrong and what would fix it. */
  message: string;
}

export interface ValidationContext {
  /** Spendable cash in USD. */
  cashUsd: number;
  /** Units of the open market currently held. 0 when flat. */
  position: number;
  /** Live price. Null when unknown — checks that need it are skipped, not guessed. */
  price: number | null;
  /**
   * Is a buy already resting in this market, unfilled?
   *
   * Exits said in the SAME sentence as a buy have always been allowed against
   * a position that does not exist yet — they bind to the entry's fill. Exits
   * said a moment LATER were not, and that is the same order either way.
   *
   * Reported live, 23 Sep 2026: a resting buy was placed, and the very next
   * sentence — "sell 70% of my PUMP at 0.0042 and the remaining 30% at
   * 0.0048" — came back "You have nothing to sell in this market." Literally
   * true and useless: the tokens were on their way, the exits would bind to
   * the same fill, and the user was amending the order they had just placed.
   */
  restingBuy?: boolean;
}

/*
 * Slippage ceilings.
 *
 * 10% is where a reasonable memecoin order stops being reasonable; above 50%
 * you are not setting a tolerance, you are agreeing to be robbed, and the
 * number is almost always a typo (500 meaning 5.00%).
 */
const SLIPPAGE_WARN_BPS = 1_000;
const SLIPPAGE_MAX_BPS = 5_000;

/**
 * A price or a size, inside a message.
 *
 * `maximumFractionDigits: 2` rendered every memecoin level as "$0" — 0.0042 is
 * two decimal places of nothing — so a refusal that named a price named the
 * wrong one on the entire market cipher exists to trade. Significant figures
 * below a dollar, ordinary cents above it.
 */
const money = (n: number) =>
  n !== 0 && Math.abs(n) < 1_000
    ? `$${Number(n.toPrecision(5))}`
    : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** The size an amount resolves to, in USD, or null when it cannot be known yet. */
function usdValue(a: Amount, ctx: ValidationContext): number | null {
  switch (a.kind) {
    case "usd":
      return a.value;
    case "tokens":
      return ctx.price === null ? null : a.value * ctx.price;
    case "percentOfPosition":
      return ctx.price === null ? null : ctx.position * ctx.price * (a.value / 100);
  }
}

/**
 * Checks that apply to any amount, anywhere.
 *
 * Percentages above 100 are the interesting case: a single rule asking for
 * 140% of something is a misparse, and letting it through means arming a rule
 * whose readback reads as nonsense. A LADDER that sums past 100 is checked in
 * checkExits, because it is only visible across rules.
 */
function checkAmount(a: Amount, at: Problem["at"]): Problem[] {
  const out: Problem[] = [];
  if (!Number.isFinite(a.value) || a.value <= 0) {
    out.push({ severity: "error", at, message: "That is not an amount." });
    return out;
  }
  if (a.kind === "percentOfPosition" && a.value > 100) {
    out.push({
      severity: "error",
      at,
      message: `You cannot sell ${a.value}% of a position. The most is everything.`,
    });
  }
  return out;
}

/** Triggers that are arithmetically impossible, rather than merely unwise. */
function checkTrigger(t: Trigger, at: Problem["at"]): Problem[] {
  switch (t.kind) {
    case "priceMultiple":
      /* 1x is your entry and below it is a loss. Someone typing "take profit
         at 0.8x" has inverted a stop, and arming it as a take-profit would
         sell them out at a loss while the readback said "profit". */
      return t.value > 1
        ? []
        : [
            {
              severity: "error",
              at,
              message: `${t.value}× is at or below your entry, so it is not a profit. Did you mean a stop?`,
            },
          ];

    case "drawdownFromEntry":
      return t.percent > 0 && t.percent < 100
        ? []
        : [
            {
              severity: "error",
              at,
              message: "A stop has to be between 0% and 100% below your entry.",
            },
          ];

    case "trailingStop":
      return t.percent > 0 && t.percent < 100
        ? []
        : [
            {
              severity: "error",
              at,
              message: "A trailing stop has to be between 0% and 100% off the high.",
            },
          ];

    case "priceAbsolute":
      return t.value > 0
        ? []
        : [{ severity: "error", at, message: "That is not a price." }];

    case "duration":
      return t.seconds > 0
        ? []
        : [{ severity: "error", at, message: "That is not a length of time." }];

    case "timeAbsolute":
      return Number.isFinite(Date.parse(t.iso))
        ? []
        : [{ severity: "error", at, message: "That is not a time I can read." }];
  }
}

/**
 * Exits that contradict or shadow each other.
 *
 * Both are warnings rather than errors, deliberately: neither is impossible,
 * and refusing an order because it is unusual is how a tool starts arguing
 * with a trader. They belong in the readback, where the user can see them and
 * decide.
 */
function checkExitSet(exits: ExitRule[], reference: number | null): Problem[] {
  const out: Problem[] = [];

  const stops = exits.filter((e) => e.trigger.kind === "drawdownFromEntry");
  const trails = exits.filter((e) => e.trigger.kind === "trailingStop");

  if (stops.length && trails.length) {
    out.push({
      severity: "warning",
      at: "exits",
      message:
        "You have a fixed stop and a trailing stop on the same position. Whichever is hit first wins; the other never fires.",
    });
  }

  /*
   * A stop that can never be reached.
   *
   * Two fixed stops, and if the shallower one sells everything, the deeper one
   * is dead code — the position is already flat by the time price gets there.
   * Worth saying, because it usually means the user meant a ladder and wrote
   * two whole-position exits.
   */
  const whole = stops.filter(
    (e) => e.amount.kind === "percentOfPosition" && e.amount.value === 100,
  );
  if (whole.length > 1) {
    out.push({
      severity: "warning",
      at: "exits",
      message:
        "Two stops each sell the whole position, so only the first one can ever fire.",
    });
  }

  /*
   * A LADDER THAT SELLS MORE THAN YOU HOLD.
   *
   * Percentages are frozen into tokens when the order is placed (19 Sep
   * 2026) — "half at 2x, half at 3x, half at 4x" is 150% of the position, not
   * the 87.5% it was when each half was taken of whatever was left. A sell
   * never executes short, so the last rung waits for tokens that will not be
   * there. A warning, not a refusal: it does no harm, and buying more would
   * wake it. Only targets are summed — a stop and a target are alternatives,
   * and both selling everything is the normal case.
   */
  const share = (e: ExitRule) =>
    e.amount.kind === "percentOfPosition" ? e.amount.value : 0;

  /*
   * AN ERROR, like the price ladder below, and for the user's reason: you
   * cannot sell 100% twice. It was a warning, which was harmless while the
   * grammar read one percentage target per sentence. "Take profit 1 at +20%,
   * take profit 2 at +50%" now reads both, each selling everything, and the
   * second is dead the moment it is armed.
   */
  const multiples = exits.filter((e) => e.trigger.kind === "priceMultiple");
  const laddered = multiples.reduce((sum, e) => sum + share(e), 0);
  if (laddered > 100 && multiples.length > 1) {
    const gains = multiples
      .map((e) => (e.trigger.kind === "priceMultiple" ? Math.round((e.trigger.value - 1) * 1000) / 10 : 0))
      .sort((a, b) => a - b);
    const signed = (g: number) => (g >= 0 ? `+${g}%` : `${g}%`);
    out.push({
      severity: "error",
      at: "exits",
      message:
        `Your targets add up to ${laddered}% of the position — the first to trigger sells all of it and the rest can never fire. ` +
        `Give me one target, or split them: 70% at ${signed(gains[0])} and 30% at ${signed(gains[gains.length - 1])}.`,
    });
  }

  /*
   * THE SAME SUM, FOR PRICES RATHER THAN MULTIPLES.
   *
   * Only `priceMultiple` was ever added up, and a price is how people
   * actually write a ladder. Reported live, 23 Sep 2026:
   *
   *   "buy $500 of PUMP at 0.0040, stop loss at 0.0042, target at 0.0048"
   *
   * armed two exits selling 100% each, 200% of a position that does not
   * exist yet, and nothing said a word. Whichever fires first takes the whole
   * position; the other waits forever for tokens it will never see, while the
   * card goes on showing an armed take-profit that cannot fire.
   *
   * GROUPED BY SIDE, because a stop and a target ARE alternatives and both
   * selling everything is the normal, correct case. Two exits on the SAME
   * side of the entry are a ladder, and a ladder has to add to 100.
   */
  if (reference !== null && reference > 0) {
    for (const [side, above] of [["targets", true], ["stops", false]] as const) {
      const rungs = exits.filter(
        (e) => e.trigger.kind === "priceAbsolute" && e.trigger.value > reference === above,
      );
      if (rungs.length < 2) continue;
      const total = rungs.reduce((sum, e) => sum + share(e), 0);
      if (total <= 100) continue;

      /*
       * AN ERROR, NOT A WARNING. The user's call, 23 Sep 2026: "you cannot
       * have two target prices, because you cannot sell 100% two times, so
       * tell one target price."
       *
       * A warning would arm it and mention it afterwards, and what gets armed
       * is an order that cannot do what it says — the first rung takes the
       * whole position and every later one waits forever for tokens that will
       * never arrive. The card then shows an exit that is already dead. That
       * is not a consequence to note after the fact; it is an order to refuse.
       */
      const levels = rungs
        .map((e) => (e.trigger.kind === "priceAbsolute" ? e.trigger.value : 0))
        .sort((a, b) => a - b);
      const [first, last] = above
        ? [levels[0], levels[levels.length - 1]]
        : [levels[levels.length - 1], levels[0]];
      const word = above ? "targets" : "stops";

      out.push({
        severity: "error",
        at: "exits",
        /* The split is spelled out in the user's own numbers, because "that
           adds to 200%" tells them it is broken and this tells them what to
           type instead. */
        message:
          `Two ${word} each selling ${share(rungs[0])}% is ${total}% of the position — the first to trigger sells all of it and the second can never fire. ` +
          `Give me one ${word.slice(0, -1)}, or split them: 70% at ${money(first)} and 30% at ${money(last)}.`,
      });
    }
  }

  /* Two rules at the identical level is almost always a duplicate from a
     re-parse, not an intention. */
  const seen = new Set<string>();
  for (const e of exits) {
    const key = JSON.stringify(e.trigger);
    if (seen.has(key)) {
      out.push({
        severity: "warning",
        at: `exit:${e.id}`,
        message: "This fires at the same level as an earlier rule.",
      });
    }
    seen.add(key);
  }

  return out;
}

/**
 * Validate one compiled order against the account.
 *
 * Returns every problem rather than the first, because a readback showing one
 * error, then another after it is fixed, then a third, is how a user gives up
 * on a sentence they could have corrected in one go.
 */
/**
 * A price more than this far from the market is asked about, never armed.
 *
 * Half. Found live, 19 Sep 2026: "a target price of one twenty dollars" was
 * read as $21 with SOL at $112 — a target the user placed above the market
 * armed 81% below it. Whoever misreads a number, the parser or the model, the
 * number itself gives the mistake away. A real order that far out is rare
 * enough that asking costs nothing, and it can always be said as a
 * percentage ("stop at -60%"), which this does not question.
 */
const FAR_FROM_MARKET = 0.5;
/** How far above the price a sell is still taken as meant: ten times. */
const SELL_ABOVE_LIMIT = 10;

function checkPricesNearMarket(spec: OrderSpec, ctx: ValidationContext): Problem[] {
  if (ctx.price === null || !(ctx.price > 0)) return [];
  const out: Problem[] = [];
  const market = ctx.price;
  const far = (p: number) => Math.abs(p - market) / market > FAR_FROM_MARKET;
  /*
   * A PERCENTAGE STOPS BEING READABLE LONG BEFORE IT STOPS BEING CORRECT.
   * "128.8 million" read against a $1 token produced "12886134811% above the
   * price" — a figure nobody parses, in a refusal whose whole job is to be
   * understood. Past about twenty times the price a multiple says it better.
   */
  const pct = (p: number) => {
    const ratio = Math.abs(p - market) / market;
    return ratio > 20 ? `${compactWords(p / market)}×` : `${Math.round(ratio * 100)}%`;
  };
  const side = (p: number) => (p < market ? "below" : "above");

  const limit = spec.entry?.trigger?.kind === "priceAbsolute" ? spec.entry.trigger.value : null;

  /*
   * NO BUY STOPS. The user's call, 19 Sep 2026: a buy limit is at the price
   * or BELOW, and cipher does not offer a buy that waits for the price to
   * rise. "Buy $100 of SOL at $130" with SOL at $112 used to rest as a
   * breakout buy; now it is refused, with the two things it could have meant.
   */
  const buyAbove = spec.entry?.side === "buy" && limit !== null && limit > market;
  if (buyAbove) {
    out.push({
      severity: "error",
      at: "entry",
      message: `A buy limit has to be below the current price (${money(market)}), and ${money(limit)} is above it. Say a lower price, or buy now at the market.`,
    });
  }
  /* Not on top of the refusal above: a buy at $130 with the market at $80
     is one mistake, and it was being answered twice in one breath — "has to
     be below the current price" and then "61% above the price". */
  /*
   * A SELL ABOVE THE PRICE ONLY WAITS. Placed at the wrong price it never
   * fills, so it cannot lose anything, and "sell all my bonk at 0.00004"
   * with BONK at 0.00002 is a plain double (street exam, 4 Dec 2026). Up to
   * ten times the price it is placed and said so; beyond that it is more
   * likely a misread number than a plan.
   */
  const waits = (p: number) => p > market && p / market <= SELL_ABOVE_LIMIT;
  if (limit !== null && far(limit) && !buyAbove) {
    const sellWaits = spec.entry?.side === "sell" && waits(limit);
    out.push({
      severity: sellWaits ? "warning" : "error",
      at: "entry",
      message: sellWaits
        ? `${money(limit)} is ${pct(limit)} above the price (${money(market)}) — placed as you said.`
        : `${money(limit)} is ${pct(limit)} ${side(limit)} the price (${money(market)}) — I didn't place it. Say the price you meant.`,
    });
  }

  for (const e of spec.exits) {
    if (e.trigger.kind !== "priceAbsolute") continue;
    const p = e.trigger.value;
    if (!far(p)) continue;
    /*
     * A TARGET SAID AS A TARGET, far above the price, is a big ambition, not
     * a misheard number: "take 50% off at 220" with SOL at 140 was refused
     * (street exam, 4 Dec 2026). This check exists for "one twenty" heard as
     * $21 — a misreading that lands on the WRONG side, which the side check
     * now refuses on its own. A far stop below the price still refuses: a
     * stop that only fires after an 80% fall is almost always a misheard one.
     */
    /* Every exit sells, so one above the price is a target that waits —
       named "target" or not ("take 50% off at 220"). */
    const named = (e.trigger.direction === "above" && p > market) || waits(p);
    out.push({
      severity: named ? "warning" : "error",
      at: `exit:${e.id}`,
      message: named
        ? `${money(p)} is ${pct(p)} above the price (${money(market)}) — set as you said.`
        : `${money(p)} is ${pct(p)} ${side(p)} the price (${money(market)}) — I didn't set it. Say the price you meant, or ${p > market ? 'use a multiple like "sell at 2x"' : 'use a percentage like "stop at -60%"'}.`,
    });
  }
  return out;
}

export function validateOrder(spec: OrderSpec, ctx: ValidationContext): Problem[] {
  const out: Problem[] = [];
  const { entry, exits } = spec;

  if (entry) {
    out.push(...checkAmount(entry.amount, "entry"));

    /*
     * A PERCENTAGE OF A POSITION IS NOT A BUY SIZE.
     *
     * "Buy half at $95" parses — "half" is a valid amount and $95 is a valid
     * limit — and then means nothing: half of a position you do not hold yet.
     * Without this it rested, fired a minute later when the price arrived,
     * failed to resolve a size, retried three times and died. The user found
     * out long after the price had moved, from a history row reading "could
     * not resolve the size".
     *
     * A SELL is the opposite and stays legal: "sell half" is half of what you
     * hold, which is exactly what percentOfPosition means.
     *
     * An error, not a warning — no reading of the sentence works.
     */
    if (entry.side === "buy" && entry.amount.kind === "percentOfPosition") {
      const said = entry.amount.value === 100 ? "everything" : `${entry.amount.value}%`;
      out.push({
        severity: "error",
        at: "entry",
        message: `"${said}" isn't a buy size — I don't know what it's a percentage of. Say a dollar amount or a number of tokens.`,
      });
    }

    /* Unresolved token. A warning while compiling and an ERROR at arm time —
       this function does not know which, so it reports and the caller decides.
       Arming against a null mint would buy nothing, or worse, something else. */
    if (!entry.mint) {
      out.push({
        severity: "warning",
        at: "token",
        message: `I have not resolved "${entry.token}" to a specific token yet.`,
      });
    }

    if (entry.slippageBps > SLIPPAGE_MAX_BPS) {
      out.push({
        severity: "error",
        at: "slippage",
        message: `${(entry.slippageBps / 100).toFixed(1)}% slippage is not a tolerance, it is an invitation. Did you mean ${(entry.slippageBps / 10000).toFixed(2)}%?`,
      });
    } else if (entry.slippageBps > SLIPPAGE_WARN_BPS) {
      out.push({
        severity: "warning",
        at: "slippage",
        message: `${(entry.slippageBps / 100).toFixed(1)}% slippage is wide. On a thin pool that is what you will pay.`,
      });
    }

    /* Affordability. THE reason this function takes an account and the
       compiler does not: deciding what someone can afford is a judgement, and
       it belongs in deterministic code the user can audit, not in a model. */
    if (entry.side === "buy") {
      const cost = usdValue(entry.amount, ctx);
      if (cost !== null && cost > ctx.cashUsd) {
        out.push({
          severity: "error",
          at: "entry",
          message: `That needs ${money(cost)} and you have ${money(ctx.cashUsd)}.`,
        });
      }
    }

    if (entry.side === "sell" && ctx.position <= 0) {
      out.push({
        severity: "error",
        at: "entry",
        message: "You have nothing to sell in this market.",
      });
    }

    if (entry.side === "sell" && entry.amount.kind === "tokens" && entry.amount.value > ctx.position) {
      out.push({
        severity: "error",
        at: "entry",
        message: `You hold ${ctx.position} and that sells ${entry.amount.value}.`,
      });
    }
  }

  for (const e of exits) {
    out.push(...checkAmount(e.amount, `exit:${e.id}`));
    out.push(...checkTrigger(e.trigger, `exit:${e.id}`));
  }

  out.push(...checkPricesNearMarket(spec, ctx));

  /*
   * What the exits are measured against: the price the entry rests at, the
   * fill it will get, or — with no entry — the market the position is held
   * in. It decides which exits are targets and which are stops, so it is the
   * same reference kindOf() and worseThanLimit() use.
   */
  const reference =
    entry?.trigger?.kind === "priceAbsolute" ? entry.trigger.value : ctx.price || null;
  out.push(...checkExitSet(exits, reference));

  /*
   * A STOP OR TARGET ON THE WRONG SIDE OF THE PRICE. `direction` is set from
   * the word the person used (guards/sides.ts). A stop above the price would
   * sell at once, or arm as a target nobody asked for; a target below it the
   * same. Refused with both numbers, so the misheard one is obvious.
   */
  if (reference) {
    for (const e of exits) {
      const t = e.trigger;
      if (t.kind !== "priceAbsolute" || !t.direction) continue;
      const wrong = t.direction === "below" ? t.value >= reference : t.value <= reference;
      if (!wrong) continue;
      out.push({
        severity: "error",
        at: `exit:${e.id}`,
        message:
          t.direction === "below"
            ? `A stop goes below the price, and ${money(t.value)} is above it (${money(reference)}), so it would sell at once. Say a lower price, or "sell at ${money(t.value)}" if you meant a target.`
            : `A target goes above the price, and ${money(t.value)} is below it (${money(reference)}), so it would sell at once. Say a higher price, or "stop at ${money(t.value)}" if you meant a stop.`,
      });
    }
  }

  /*
   * Exits with nothing to attach to.
   *
   * Checked last, because it is a statement about the order as a whole rather
   * than about any line in it. An exit is allowed to reference a position that
   * does not exist YET — it binds to the entry's fill — but with no entry and
   * no holding there is nothing for it to ever fire against.
   */
  if (!entry && exits.length > 0 && ctx.position <= 0 && !ctx.restingBuy) {
    out.push({
      severity: "error",
      at: "exits",
      message: "You have no position in this market for these exits to sell.",
    });
  }

  if (!entry && exits.length === 0) {
    out.push({
      severity: "error",
      at: "entry",
      message: "There is no order here.",
    });
  }

  return out;
}

/** Convenience: does anything block arming? Warnings never do. */
export function blocks(problems: Problem[]): boolean {
  return problems.some((p) => p.severity === "error");
}
