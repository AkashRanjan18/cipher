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

test("the deepest pool we can read wins; unreadable kinds and odd quotes are skipped", () => {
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
