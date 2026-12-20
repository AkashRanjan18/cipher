import type { CompileContext, OrderSpec } from "@cipher/shared";
import { choose } from "../compiler/choose.ts";
import { compile } from "../compiler/compile.ts";
import { readback } from "../compiler/readback.ts";
import { blocks, validateOrder } from "../compiler/validate.ts";
import { resolveMarket } from "../market/markets.ts";
import type { RegistryToken } from "../market/registry.ts";

/**
 * What a visitor types on the homepage, read by the real reader.
 *
 * It is the half of Sana that runs in the browser: the grammar, the same
 * refusals, the same checks. No account, no model, nothing sent anywhere and
 * nothing placed. The terminal reads the sentence again, in full, when the
 * visitor takes it there.
 *
 * The answer is an order to draw or a line to say, never a guess: a sentence
 * Sana would ask about is asked about here in the same words.
 */
export type Read =
  | {
      kind: "order";
      orders: { label: string; value: string }[];
      coin: { symbol: string; mint: string };
      /** Dollars spent, fee inside. */
      usd: number;
      /** The price a limit buy waits for; null when it buys now. */
      at: number | null;
    }
  | { kind: "say"; text: string };

/* A new account's paper cash, so "too big" means the same thing here. */
const PAPER_CASH = 10_000;

const bare = (s: string) => s.replace(/^\$/, "").toLowerCase();

/** The coin someone named, from the majors and then the registry's top hundred. */
export function findCoin(said: string, tokens: RegistryToken[]): RegistryToken | null {
  const major = resolveMarket(said);
  const want = bare(major?.base ?? said);
  return (
    tokens.find((t) => bare(t.symbol) === want) ??
    tokens.find((t) => bare(t.name) === want || t.aliases?.some((a) => bare(a) === want)) ??
    null
  );
}

function once(text: string, ctx: CompileContext) {
  return choose(compile(text, ctx), null, text, ctx.price, ctx.label).intent;
}

export function readSentence(raw: string, tokens: RegistryToken[], livePrice?: (mint: string) => number | undefined): Read {
  const text = raw.trim();
  const ctxFor = (t: RegistryToken | null): CompileContext => ({
    symbol: t?.mint ?? "",
    label: t?.symbol.replace(/^\$/, ""),
    price: t ? (livePrice?.(t.mint) ?? t.price) : undefined,
    cap: t?.cap,
    interval: "1h",
    hasPosition: false,
  });

  /* Twice, because "if it drops 10%" is a price, and which price depends on a
     coin that is only known once the sentence has been read. */
  const sol = findCoin("SOL", tokens);
  let intent = once(text, ctxFor(sol));
  let coin: RegistryToken | null = null;
  if (intent.kind === "order" && intent.spec.entry) {
    coin = findCoin(intent.spec.entry.token, tokens);
    if (!coin) {
      return {
        kind: "say",
        text: `I don\u2019t know ${intent.spec.entry.token.toUpperCase()} here. This page only has the hundred biggest coins; the terminal searches every coin on Solana.`,
      };
    }
    intent = once(text, ctxFor(coin));
  }

  switch (intent.kind) {
    case "refusal":
      return { kind: "say", text: intent.message };
    case "clarify":
      return { kind: "say", text: intent.question };
    case "order":
      break;
    default:
      return { kind: "say", text: "Sana can do that in the terminal. Here, try a buy with a stop or a target." };
  }

  const spec: OrderSpec = intent.spec;
  if (!spec.entry || spec.entry.side === "sell" || !coin) {
    return { kind: "say", text: "You have nothing to sell yet. Start with a buy, and say your exits in the same sentence." };
  }
  const price = ctxFor(coin).price ?? null;
  const problems = validateOrder(spec, { cashUsd: PAPER_CASH, position: 0, price });
  if (blocks(problems)) {
    return { kind: "say", text: problems.find((p) => p.severity === "error")!.message };
  }

  const a = spec.entry.amount;
  const at = spec.entry.trigger?.kind === "priceAbsolute" ? spec.entry.trigger.value : null;
  const usd = a.kind === "usd" ? a.value : a.kind === "tokens" && price ? a.value * (at ?? price) : null;
  if (usd === null) return { kind: "say", text: "How much, in dollars? Try “buy $50 of it”." };

  return {
    kind: "order",
    orders: readback(spec)
      .map((l) => ({ label: l.label, value: l.value }))
      /* "AFTER: nothing" is a receipt's line. On this page it is a blank box. */
      .filter((l) => !(l.label === "AFTER" && l.value === "nothing")),
    coin: { symbol: coin.symbol.replace(/^\$/, ""), mint: coin.mint },
    usd,
    at,
  };
}
