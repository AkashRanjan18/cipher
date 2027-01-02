import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coinPrice, decodePool, reservesPriceAinB, type Kind } from "../src/dex.ts";
import { choosePools } from "../src/dex-pools.ts";

/*
 * One real pool account of each kind, read from mainnet on 2 Jan 2027 with
 * Jupiter's price for the coin at the same moment (test/fixtures/dex-pools.json).
 * A wrong offset is off by orders of magnitude, not by a percent; one pool
 * against Jupiter's all-pool average is within a few percent.
 */
interface Fx {
  kind: Kind;
  sym: string;
  coin: string;
  coinDecimals: number;
  quote: string;
  jupUsd: number;
  solUsd: number;
  data: string;
  vaultA?: string;
  vaultB?: string;
}
const FX: Fx[] = JSON.parse(readFileSync(new URL("./fixtures/dex-pools.json", import.meta.url), "utf8"));
const SOL = "So11111111111111111111111111111111111111112";
const QD: Record<string, number> = { [SOL]: 9, EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6 };

for (const f of FX) {
  test(`${f.kind}: ${f.sym}'s price read from its pool matches Jupiter within 3%`, () => {
    const s = decodePool(f.kind, Buffer.from(f.data, "base64"), { [f.coin]: f.coinDecimals, [f.quote]: QD[f.quote] });
    assert.ok(s, "decodes");
    assert.ok([s.mintA, s.mintB].includes(f.coin) && [s.mintA, s.mintB].includes(f.quote), "names the coin and its quote");
    const ab = s.priceAinB ?? reservesPriceAinB(s, BigInt(f.vaultA!), BigInt(f.vaultB!));
    const inQuote = coinPrice(s, ab, f.coin, f.quote);
    assert.ok(inQuote !== null);
    const usd = inQuote * (f.quote === SOL ? f.solUsd : 1);
    assert.ok(Math.abs(usd / f.jupUsd - 1) < 0.03, `ours ${usd} vs Jupiter ${f.jupUsd}`);
  });
}

test("a pool for some other pair gives no price, never a wrong one", () => {
  const f = FX[0];
  const s = decodePool(f.kind, Buffer.from(f.data, "base64"), { [f.coin]: f.coinDecimals, [f.quote]: QD[f.quote] })!;
  assert.equal(coinPrice(s, s.priceAinB, "SomeOtherMint1111111111111111111111111111111", f.quote), null);
});

test("missing decimals (Orca, Meteora) mean no price rather than a guess", () => {
  const f = FX.find((x) => x.kind === "whirlpool")!;
  assert.equal(decodePool(f.kind, Buffer.from(f.data, "base64"), {})!.priceAinB, null);
});

test("a truncated account is refused", () => {
  for (const f of FX) assert.equal(decodePool(f.kind, Buffer.from(f.data, "base64").subarray(0, 100), {}), null);
});

test("with no volume figures the deepest readable pool wins; unreadable kinds and odd quotes are skipped", () => {
  const pool = (id: string, type: string, quote: string, liquidity: number) => ({ id, type, quoteAsset: quote, liquidity, baseAsset: { id: "COIN", decimals: 6 } });
  const chosen = choosePools(
    [
      pool("small", "raydium-clmm", SOL, 1_000),
      pool("deep-but-unknown-kind", "goonv2", SOL, 9_000_000),
      pool("deep-but-odd-quote", "orca-whirlpool", "SomeQuote", 9_000_000),
      pool("best", "meteora-dlmm", SOL, 50_000),
    ],
    ["COIN"],
  );
  assert.equal(chosen.get("COIN")?.pool, "best");
  assert.equal(chosen.get("COIN")?.kind, "dlmm");
});

test("the busiest pool wins among those at least a tenth as deep as the deepest", () => {
  const pool = (id: string, liquidity: number, volume24h: number) => ({ id, type: "raydium-clmm", quoteAsset: SOL, liquidity, volume24h, baseAsset: { id: "COIN", decimals: 6 } });
  const pick = (...p: ReturnType<typeof pool>[]) => choosePools(p, ["COIN"]).get("COIN")?.pool;
  assert.equal(pick(pool("deep-quiet", 1_000_000, 10_000), pool("busy", 200_000, 900_000)), "busy");
  /* Busy but too thin to trust with the price. */
  assert.equal(pick(pool("deep-quiet", 1_000_000, 10_000), pool("thin-busy", 50_000, 900_000)), "deep-quiet");
});

test("a concentrated swap's size follows from the price move and the liquidity", async () => {
  const { concentratedSwap } = await import("../src/dex.ts");
  const Q = 2n ** 64n;
  const base = { kind: "whirlpool" as const, mintA: "COIN", mintB: "QUOTE", priceAinB: 1, vaultA: "", vaultB: "", decA: 6, decB: 6, owedA: 0n, owedB: 0n, liquidity: 10n ** 12n };
  const before = { ...base, sqrtX64: Q };
  const after = { ...base, sqrtX64: (Q * 101n) / 100n }; // sqrt price +1%
  const buy = concentratedSwap(before, after, "COIN", "QUOTE")!;
  /* L x ds = 1e12 x 0.01 = 1e10 raw = 10,000 quote units; the coin's price rose, so a buy. */
  assert.equal(buy.side, "buy");
  assert.ok(Math.abs(buy.quoteAmount - 10_000) < 1, String(buy.quoteAmount));
  /* The same move seen from the other side of the pair: the coin is B, and its price fell. */
  const flipped = (s: typeof before) => ({ ...s, mintA: "QUOTE", mintB: "COIN" });
  const sell = concentratedSwap(flipped(before), flipped(after), "COIN", "QUOTE")!;
  assert.equal(sell.side, "sell");
  assert.ok(Math.abs(sell.quoteAmount - 1e12 * (1 - 1 / 1.01) / 1e6) < 1, String(sell.quoteAmount));
  /* No price move, no trade. */
  assert.equal(concentratedSwap(before, before, "COIN", "QUOTE"), null);
});

test("Meteora DAMM v2: a real MET/USDC pool reads within 1% of Jupiter's price", async () => {
  const { decodePool, coinPrice } = await import("../src/dex.ts");
  const { readFileSync } = await import("node:fs");
  const data = readFileSync(new URL("./fixtures/damm-v2-met.bin", import.meta.url));
  const MET = "METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const s = decodePool("dammV2", data, { [MET]: 6, [USDC]: 6 })!;
  assert.equal(s.mintB, USDC);
  const p = coinPrice(s, s.priceAinB!, s.mintA, USDC)!;
  /* Jupiter had MET at $0.156428 when the account was read. */
  assert.ok(Math.abs(p / 0.15642824409350078 - 1) < 0.01, String(p));
  assert.equal(decodePool("dammV2", data.subarray(0, 400), {}), null);
});
