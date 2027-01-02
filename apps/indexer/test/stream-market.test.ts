import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Market } from "../src/stream/market.ts";
import { swapsOf, type Swap, type RawTx } from "../src/stream/swaps.ts";
import { toRawTx } from "../src/stream/grpc.ts";
import { base58 } from "../src/dex.ts";
import { WSOL } from "../src/stream/programs.ts";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const swap = (o: Partial<Swap>): Swap => ({
  signature: "s", slot: 100, wallet: "W1", mint: "COIN", side: "buy", coinAmount: 1000, quoteAmount: 1,
  quoteMint: WSOL, price: 0.001, pool: "P1", venue: "pumpswap", poolCoin: 1e6, poolQuote: 50, ...o,
});
const T0 = Date.UTC(2027, 0, 3, 12, 0, 0);

test("volume and counts land in the right windows and age out", () => {
  const m = new Market();
  m.addSwap(swap({ side: "buy", quoteAmount: 1 }), 100, T0);              // $100
  m.addSwap(swap({ side: "sell", quoteAmount: 0.5, wallet: "W2" }), 100, T0 + 10 * 60_000); // $50, 10 min later
  let s = m.stats("COIN", 100, T0 + 10 * 60_000)!;
  assert.equal(s.volumeUsd.m5, 50);
  assert.equal(s.volumeUsd.h1, 150);
  assert.equal(s.volumeUsd.h24, 150);
  assert.deepEqual([s.buys.h1, s.sells.h1, s.traders], [1, 1, 2]);
  s = m.stats("COIN", 100, T0 + 2 * 3_600_000)!;
  assert.equal(s.volumeUsd.h1, 0);
  assert.equal(s.volumeUsd.h24, 150);
});

test("price follows the newest slot, in dollars, and dust never sets it", () => {
  const m = new Market();
  m.addSwap(swap({ slot: 10, price: 0.001, quoteAmount: 1 }), 100, T0);
  m.addSwap(swap({ slot: 9, price: 0.5, quoteAmount: 1 }), 100, T0);          // older slot
  m.addSwap(swap({ slot: 11, price: 9, quoteAmount: 0.000001 }), 100, T0);     // dust
  const s = m.stats("COIN", 100, T0)!;
  assert.equal(s.priceUsd, 0.1);
  assert.equal(s.priceSol, 0.001);
  /* A USDC trade prices in dollars directly. */
  m.addSwap(swap({ slot: 12, price: 0.12, quoteMint: USDC, quoteAmount: 10, pool: "P2", poolQuote: 1000 }), 100, T0);
  const t = m.stats("COIN", 100, T0)!;
  assert.equal(t.priceUsd, 0.12);
  /* Liquidity sums both pools, twice their quote side: 50 SOL * $100 * 2 + $1000 * 2. */
  assert.equal(t.liquidityUsd, 12_000);
  assert.equal(t.venue, "pumpswap");
});

test("snipers are buyers within two slots of the launch; the creator's trades are tracked apart", () => {
  const m = new Market();
  m.addLaunch({ signature: "L", slot: 500, mint: "COIN", creator: "DEV", venue: "pumpfun", devCoins: 0 }, T0);
  m.addSwap(swap({ slot: 500, wallet: "DEV", coinAmount: 5000 }), 100, T0);
  m.addSwap(swap({ slot: 501, wallet: "S1" }), 100, T0);
  m.addSwap(swap({ slot: 502, wallet: "S2" }), 100, T0);
  m.addSwap(swap({ slot: 503, wallet: "LATE" }), 100, T0);
  m.addSwap(swap({ slot: 504, wallet: "DEV", side: "sell", coinAmount: 2000 }), 100, T0);
  const s = m.stats("COIN", 100, T0)!;
  assert.equal(s.snipers, 2);
  assert.equal(s.devNet, 3000);
  assert.equal(m.newest()[0].mint, "COIN");
  assert.equal(m.newest()[0].launch!.venue, "pumpfun");
});

test("a coin nobody traded for a day is forgotten", () => {
  const m = new Market();
  m.addSwap(swap({}), 100, T0);
  assert.equal(m.evict(T0 + 23 * 3_600_000), 0);
  assert.equal(m.evict(T0 + 25 * 3_600_000), 1);
  assert.equal(m.size, 0);
});

test("a real transaction survives the trip through the stream's wire format unchanged", () => {
  const txs: RawTx[] = JSON.parse(readFileSync(new URL("./fixtures/stream-txs.json", import.meta.url), "utf8"));
  const decode = (s: string) => {
    /* base58 -> bytes, the inverse of what the stream does */
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let n = 0n;
    for (const ch of s) n = n * 58n + BigInt(A.indexOf(ch));
    const out: number[] = [];
    while (n > 0n) out.unshift(Number(n & 255n)), (n >>= 8n);
    for (const ch of s) { if (ch !== "1") break; out.unshift(0); }
    return Uint8Array.from(out);
  };
  let same = 0;
  for (const tx of txs.slice(0, 20)) {
    const wire = {
      slot: tx.slot,
      transaction: {
        signature: decode(tx.signature), isVote: false,
        transaction: { message: { accountKeys: tx.accountKeys.map(decode) } },
        meta: {
          err: null, preBalances: tx.preBalances, postBalances: tx.postBalances,
          preTokenBalances: tx.preTokenBalances, postTokenBalances: tx.postTokenBalances,
          logMessages: tx.logMessages, logMessagesNone: false, loadedWritableAddresses: [], loadedReadonlyAddresses: [],
        },
      },
    };
    const back = toRawTx(wire)!;
    assert.equal(back.signature, tx.signature);
    assert.equal(base58(decode(tx.accountKeys[0])), tx.accountKeys[0]);
    if (JSON.stringify(swapsOf(back)) === JSON.stringify(swapsOf(tx))) same++;
  }
  assert.equal(same, 20);
});

test("a failed or vote transaction from the stream is dropped", () => {
  const base = { slot: 1, transaction: { signature: new Uint8Array([1]), isVote: false, transaction: { message: { accountKeys: [] } }, meta: { err: { err: new Uint8Array([1]) } } } };
  assert.equal(toRawTx(base), null);
  assert.equal(toRawTx({ ...base, transaction: { ...base.transaction, isVote: true, meta: { err: null } } }), null);
});

test("the fast base58 matches the original on real addresses, signatures and leading zeros", async () => {
  const { b58 } = await import("../src/stream/b58.ts");
  const samples = [new Uint8Array(32), Uint8Array.from([0, 0, 1, 2, 3]), Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 255)];
  for (let k = 0; k < 500; k++) samples.push(Uint8Array.from({ length: 32 }, () => Math.floor(Math.random() * 256)));
  for (const s of samples) assert.equal(b58(s), base58(s));
});

test("base58 decoding is the exact inverse of encoding", async () => {
  const { b58, b58decode } = await import("../src/stream/b58.ts");
  for (let k = 0; k < 300; k++) {
    const bytes = Uint8Array.from({ length: k % 3 === 0 ? 64 : 32 }, (_, i) => (i < (k % 4) ? 0 : Math.floor(Math.random() * 256)));
    assert.deepEqual(b58decode(b58(bytes)), bytes);
  }
  assert.equal(b58decode("0OIl"), null);
});
