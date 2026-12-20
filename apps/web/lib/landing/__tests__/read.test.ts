import { test } from "node:test";
import assert from "node:assert/strict";
import { readSentence } from "../read.ts";
import { FLOWS } from "../flows.ts";
import type { RegistryToken } from "../../market/registry.ts";

const t = (symbol: string, name: string, price: number, mint = symbol): RegistryToken => ({
  mint, symbol, name, price, cap: 1e8, decimals: 6, verified: true,
});
const TOKENS = [
  t("SOL", "Wrapped SOL", 100, "So11111111111111111111111111111111111111112"),
  t("$WIF", "dogwifhat", 0.2, "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"),
  t("JUP", "Jupiter", 0.5), t("Bonk", "Bonk", 0.00002), t("PUMP", "Pump", 0.003),
];
const read = (s: string) => readSentence(s, TOKENS);

test("every example on the page reads the same when a visitor types it", () => {
  for (const f of FLOWS) {
    const r = read(f.say);
    assert.equal(r.kind, "order", f.say);
    if (r.kind !== "order") continue;
    assert.equal(r.usd, f.usd);
    assert.equal(r.orders.length, f.orders.length, f.say);
    assert.equal(r.coin.symbol.toUpperCase(), f.coin.symbol);
  }
});

test("a percentage limit is measured from THAT coin's price, not SOL's", () => {
  const r = read("buy $300 of WIF if it drops 10%");
  assert.ok(r.kind === "order" && r.at !== null && Math.abs(r.at - 0.18) < 1e-9);
});

test("a live price beats the registry's", () => {
  const r = readSentence("buy $300 of WIF if it drops 10%", TOKENS, () => 0.1);
  assert.ok(r.kind === "order" && r.at !== null && Math.abs(r.at - 0.09) < 1e-9);
});

test("what cannot be drawn is said, never guessed", () => {
  for (const s of ["buy SOL", "sell half my SOL", "what's the weather", "don't buy sol", "buy $50 of notacoin", "buy $50000 of SOL", "hello", "what's my cash", "buy $100 of SOL at $200"]) {
    const r = read(s);
    assert.equal(r.kind, "say", `${s} => ${JSON.stringify(r)}`);
    if (r.kind === "say") console.log(`  ${s} => ${r.text}`);
  }
});

test("a plain buy is one box", () => {
  const r = read("buy $50 of PUMP");
  assert.ok(r.kind === "order" && r.orders.length === 1 && r.at === null);
});
