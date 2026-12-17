import { test } from "node:test";
import assert from "node:assert/strict";
import { INTENT_VERSION, ORDER_SPEC_VERSION, type Compiled, type OrderSpec } from "@cipher/shared";
import { choose } from "../choose.ts";

/* The four wrong trades of the fresh 1,000-sentence exam, 15 Dec 2026: the
   model filled each as an order, and each must come out refused. */

const modelOrder = (side: "buy" | "sell", token: string, amount: NonNullable<OrderSpec["entry"]>["amount"], trigger: NonNullable<OrderSpec["entry"]>["trigger"] = null): Compiled => ({
  version: INTENT_VERSION,
  intent: {
    kind: "order",
    spec: {
      version: ORDER_SPEC_VERSION,
      entry: { side, token, mint: token.toUpperCase(), amount, slippageBps: 300, privateSubmission: true, priority: "normal", tipSol: null, trigger },
      exits: [],
      source: "model",
      warnings: [],
    },
  },
  source: "model",
  warnings: [],
});
const unread: Compiled = { version: INTENT_VERSION, intent: { kind: "refusal", reason: "notUnderstood", message: "no" }, source: "grammar", warnings: [] };

for (const [text, token, usd, price] of [
  ["bet against eth with $15", "eth", 15, 4000],
  ["bet against BTC with 1500 usd asap", "btc", 1500, 100000],
  ["bet against BTC with $15", "btc", 15, 100000],
] as const) {
  test(`"${text}" is a short, refused whichever side the model picked`, () => {
    for (const side of ["buy", "sell"] as const) {
      const out = choose(unread, modelOrder(side, token, { kind: "usd", value: usd }), text, price);
      assert.equal(out.intent.kind, "refusal", `${side}: ${JSON.stringify(out.intent)}`);
      assert.match((out.intent as { message: string }).message, /no shorting/);
    }
  });
}

test('"stop loss on my btc at $120,000" with BTC at 100,000 is refused, not armed as a target', () => {
  const out = choose(
    unread,
    modelOrder("sell", "btc", { kind: "percentOfPosition", value: 100 }, { kind: "priceAbsolute", value: 120000 }),
    "stop loss on my btc at $120,000",
    100000,
  );
  assert.equal(out.intent.kind, "refusal");
  assert.match((out.intent as { message: string }).message, /A stop goes below the price/);
});

test("a real stop below the price still goes through", () => {
  const out = choose(
    unread,
    modelOrder("sell", "btc", { kind: "percentOfPosition", value: 100 }, { kind: "priceAbsolute", value: 85000 }),
    "stop loss on my btc at 85000",
    100000,
  );
  assert.equal(out.intent.kind, "order");
});

test("a target above the price still goes through", () => {
  const out = choose(
    unread,
    modelOrder("sell", "btc", { kind: "percentOfPosition", value: 100 }, { kind: "priceAbsolute", value: 120000 }),
    "sell my btc at 120000",
    100000,
  );
  assert.equal(out.intent.kind, "order");
});

test('"set a stop at $150,000 on my btc" reads the comma and names it a stop (fresh exam 2)', async () => {
  const { nameSides } = await import("../guards/sides.ts");
  const s = nameSides("set a stop at $150,000 on my btc", {
    version: ORDER_SPEC_VERSION,
    entry: null,
    exits: [{ id: "x", trigger: { kind: "priceAbsolute", value: 150000 }, amount: { kind: "percentOfPosition", value: 100 } }],
    source: "grammar",
    warnings: [],
  } as OrderSpec);
  assert.equal((s.exits[0].trigger as { direction?: string }).direction, "below");
});

/* Fresh exam 2, 16 Dec 2026: the model dropped "when it drops to $100" and
   bought at once; the target's unsaid 100% hid the missing $100. */
for (const [text, usd, target] of [
  ["if Sol drops to $100 buy 150$, target $250", 150, 250],
  ["buy 500 dollars of sol when it drops to $100, target $200", 500, 200],
  ["buy $2k of solana when it drops to $100, target $250", 2000, 250],
] as const) {
  test(`"${text}" never buys at the market`, async () => {
    const { compile } = await import("../compile.ts");
    const ctx = { symbol: "SOL", label: "SOL", interval: "1h", hasPosition: true, price: 140, heldQty: 1e9 } as never;
    const model: Compiled = modelOrder("buy", "sol", { kind: "usd", value: usd });
    (model.intent as { spec: OrderSpec }).spec.exits = [
      { id: "t", trigger: { kind: "priceAbsolute", value: target, direction: "above" }, amount: { kind: "percentOfPosition", value: 100 } },
    ] as OrderSpec["exits"];
    const out = choose(compile(text, ctx), model, text, 140);
    if (out.intent.kind === "order") {
      const t = out.intent.spec.entry?.trigger;
      assert.ok(t && t.kind === "priceAbsolute" && t.value === 100, JSON.stringify(out.intent.spec.entry));
    }
  });
}
