import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../src/launches.ts";
import { Board } from "../src/board.ts";

/* Real messages from the live feed, 2 Dec 2026 (signatures shortened). */
const CREATE = {
  signature: "55BRjLeP",
  mint: "EoN3XuWbpSFU8igEr73Rz5RCL86vDuMk9qSHGprsjAcA",
  traderPublicKey: "HTLtd6Cup7X2EtLdrf6t21kK55mrGfTPB7BEgJHNay6c",
  txType: "create",
  initialBuy: 1763352.433103,
  solAmount: 0.049382714,
  bondingCurveKey: "BwWDAx2KRb9QsnnojW7F6avVJQvVHUfswGzaxQYTpkEW",
  vTokensInBondingCurve: 1071236647.566897,
  vSolInBondingCurve: 30.049382713999975,
  marketCapSol: 28.051115299547703,
  name: "Loaf-Sized Leopard",
  symbol: "LOAF",
  uri: "https://ipfs.io/ipfs/QmWq18XaUTbPkEfxZuAedmuC1WRfn7934v2VaM9ZKnHaap",
  is_mayhem_mode: false,
  pool: "pump",
};
const MIGRATE = {
  signature: "3vWGUz3G",
  mint: "GgVeJehA6qdN6cVrZSS4NfvAAYTmTausrthiyA4Spump",
  txType: "migrate",
  pool: "pump-amm",
};

test("a launch carries the curve's own price, matching the feed's market cap", () => {
  const e = parse(CREATE);
  assert.equal(e?.kind, "launch");
  if (e?.kind !== "launch") return;
  assert.equal(e.symbol, "LOAF");
  assert.equal(e.curve, "BwWDAx2KRb9QsnnojW7F6avVJQvVHUfswGzaxQYTpkEW");
  /* price x one billion is the market cap PumpPortal sent, to 9 digits */
  assert.ok(Math.abs((e.priceSol * 1e9) / CREATE.marketCapSol - 1) < 1e-9);
  assert.equal(e.creatorBuySol, 0.049382714);
});

test("a graduation names the token and where it went", () => {
  assert.deepEqual(parse(MIGRATE), {
    kind: "graduation",
    mint: MIGRATE.mint,
    venue: "pump-amm",
    signature: "3vWGUz3G",
  });
});

test("anything not understood is dropped, never guessed", () => {
  assert.equal(parse({ message: "Successfully subscribed to token creation events." }), null);
  assert.equal(parse({ ...CREATE, vTokensInBondingCurve: 0 }), null);
  assert.equal(parse({ ...CREATE, mint: undefined }), null);
  assert.equal(parse({ txType: "buy", mint: "x" }), null);
  assert.equal(parse("not an object"), null);
});

test("the board: newest first, graduations move tokens across, repeats ignored", () => {
  const b = new Board(3);
  const launch = (mint: string) => parse({ ...CREATE, mint })!;
  b.apply(launch("A"), 1);
  b.apply(launch("B"), 2);
  b.apply(launch("A"), 3); // a reconnect repeating itself
  assert.deepEqual(b.fresh().map((r) => r.mint), ["B", "A"]);

  b.apply(parse({ ...MIGRATE, mint: "A" })!, 4);
  assert.deepEqual(b.fresh().map((r) => r.mint), ["B"]);
  assert.equal(b.graduated()[0].mint, "A");
  assert.equal(b.graduated()[0].row?.seenAt, 1);

  /* a graduation for a token launched before cipher was listening */
  b.apply(parse({ ...MIGRATE, mint: "Z" })!, 5);
  assert.deepEqual(b.graduated().map((g) => g.mint), ["Z", "A"]);
  assert.equal(b.graduated()[0].row, null);
});

test("the board is bounded", () => {
  const b = new Board(3);
  for (const m of ["A", "B", "C", "D"]) b.apply(parse({ ...CREATE, mint: m })!, 0);
  assert.equal(b.size, 3);
  assert.deepEqual(b.fresh().map((r) => r.mint), ["D", "C", "B"]);
});

test("the board survives a restart, minus anything over an hour old", () => {
  const now = 10_000_000;
  const a = new Board(10);
  a.apply({ kind: "launch", mint: "OLD", symbol: "O", name: "O" } as never, now - 2 * 60 * 60_000);
  a.apply({ kind: "launch", mint: "NEW", symbol: "N", name: "N" } as never, now - 60_000);
  const b = new Board(10);
  assert.equal(b.load(JSON.parse(JSON.stringify(a.dump())), now), 1);
  assert.deepEqual(b.fresh().map((r) => r.mint), ["NEW"]);
  assert.equal(new Board().load("garbage", now), 0);
  assert.equal(new Board().load(null, now), 0);
});
