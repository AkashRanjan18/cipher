/*
 * The /build path: cipher's fee is a SOL transfer inside the swap, at the
 * schedule exactly, and the execute route only sends a transaction whose
 * message is byte-for-byte the one cipher built.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemProgram, VersionedTransaction } from "@solana/web3.js";
import { assemble, sealTicket, openTicket, messageHash, readSigned, FEE_WALLET, type BuildResponse, type Ticket } from "../build.ts";
import { buyFee, sellFee } from "../cipher-fee.ts";

process.env.CRON_SECRET ??= "test-secret-at-least-16-chars";

const L = 1_000_000_000;

test("buy: $10 is $9 into the swap and $1 to cipher, $10 in total", () => {
  const solUsd = 50;
  const total = BigInt(Math.round(10 / solUsd * L));
  const f = buyFee({ totalLamports: total, solUsd, discount: 0 })!;
  assert.equal(f.feeLamports + f.swapLamports, total);
  assert.ok(Math.abs(f.feeUsd - 1) < 1e-9);
  assert.ok(Math.abs((Number(f.swapLamports) / L) * solUsd - 9) < 1e-6);
});

test("buy: 1% over $100, and the invitee pays 10% less", () => {
  const solUsd = 100;
  const f = buyFee({ totalLamports: BigInt(Math.round(1010 / solUsd * L)), solUsd, discount: 0 })!;
  assert.ok(Math.abs(f.feeUsd - 10) < 0.01, `fee ${f.feeUsd}`);
  const d = buyFee({ totalLamports: BigInt(Math.round(10 / solUsd * L)), solUsd, discount: 0.1 })!;
  assert.ok(Math.abs(d.feeUsd - 0.9) < 1e-9);
});

test("buy: too small to cover the fee is refused, never a negative swap", () => {
  assert.equal(buyFee({ totalLamports: BigInt(Math.round(0.9 / 50 * L)), solUsd: 50, discount: 0 }), null);
});

test("sell: the schedule, but never more than half the least SOL the sale brings", () => {
  const solUsd = 50;
  const full = sellFee({ usd: 20, solUsd, discount: 0, minOutLamports: BigInt(Math.round(0.38 * L)) });
  assert.equal(full.feeLamports, BigInt(Math.round(0.02 * L)));
  const dust = sellFee({ usd: 0.6, solUsd, discount: 0, minOutLamports: BigInt(Math.round(0.01 * L)) });
  assert.equal(dust.feeLamports, BigInt(Math.round(0.005 * L)));
});

const taker = Keypair.generate();
const pool = Keypair.generate().publicKey.toBase58();
const program = Keypair.generate().publicKey.toBase58();
const rawIx = (tag: number) => ({
  programId: program,
  accounts: [
    { pubkey: taker.publicKey.toBase58(), isSigner: true, isWritable: true },
    { pubkey: pool, isSigner: false, isWritable: true },
  ],
  data: Buffer.from([tag]).toString("base64"),
});
const build: BuildResponse = {
  inAmount: "1000",
  outAmount: "5000",
  otherAmountThreshold: "4900",
  computeBudgetInstructions: [],
  setupInstructions: [rawIx(1)],
  swapInstruction: rawIx(2),
  cleanupInstruction: rawIx(3),
  otherInstructions: [rawIx(4)],
  addressesByLookupTableAddress: {},
  blockhashWithMetadata: { blockhash: Array.from(Keypair.generate().publicKey.toBytes()), lastValidBlockHeight: 100 },
};

test("assemble: setup, swap, cleanup, THEN cipher's fee, then the rest; paid by the person", () => {
  const { transaction } = assemble(build, taker.publicKey.toBase58(), BigInt(12345));
  const tx = VersionedTransaction.deserialize(transaction);
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  assert.equal(keys[0], taker.publicKey.toBase58());
  const ixs = tx.message.compiledInstructions;
  assert.deepEqual(ixs.map((i) => keys[i.programIdIndex] === program ? i.data[0] : "fee"), [1, 2, 3, "fee", 4]);
  const fee = ixs[3];
  assert.equal(keys[fee.programIdIndex], SystemProgram.programId.toBase58());
  assert.equal(keys[fee.accountKeyIndexes[1]], FEE_WALLET);
  assert.equal(Buffer.from(fee.data).readBigUInt64LE(4), BigInt(12345));
});

test("assemble: no fee, no transfer", () => {
  const tx = VersionedTransaction.deserialize(assemble(build, taker.publicKey.toBase58(), BigInt(0)).transaction);
  assert.equal(tx.message.compiledInstructions.length, 4);
});

function ticketFor(message: Uint8Array, over: Partial<Ticket> = {}): Ticket {
  return {
    msg: messageHash(message),
    wallet: taker.publicKey.toBase58(),
    mint: pool,
    side: "buy",
    swapIn: "1000",
    quotedOut: "5000",
    feeLamports: "12345",
    feeBps: 100,
    usd: 10,
    lastValidBlockHeight: 100,
    exp: Date.now() + 60_000,
    ...over,
  };
}

test("ticket: opens only for the exact message it sealed, signed by the person", () => {
  const { transaction, message } = assemble(build, taker.publicKey.toBase58(), BigInt(12345));
  const token = sealTicket(ticketFor(message));
  const tx = VersionedTransaction.deserialize(transaction);
  tx.sign([taker]);
  const signed = readSigned(Buffer.from(tx.serialize()).toString("base64"))!;
  assert.equal(signed.signed, true);
  assert.equal(signed.payer, taker.publicKey.toBase58());
  assert.ok(openTicket(token, signed.message));

  /* The same route with the fee stripped is a different message. */
  const stripped = assemble(build, taker.publicKey.toBase58(), BigInt(0)).message;
  assert.equal(openTicket(token, stripped), null);
});

test("ticket: a forged or expired one is refused", () => {
  const { message } = assemble(build, taker.publicKey.toBase58(), BigInt(12345));
  const token = sealTicket(ticketFor(message));
  const [body] = token.split(".");
  assert.equal(openTicket(`${body}.AAAA`, message), null);
  const changed = Buffer.from(JSON.stringify({ ...ticketFor(message), feeLamports: "0" })).toString("base64url");
  assert.equal(openTicket(`${changed}.${token.split(".")[1]}`, message), null);
  assert.equal(openTicket(sealTicket(ticketFor(message, { exp: Date.now() - 1 })), message), null);
});

test("readSigned: an unsigned transaction is reported as unsigned", () => {
  const { transaction } = assemble(build, taker.publicKey.toBase58(), BigInt(1));
  assert.equal(readSigned(Buffer.from(transaction).toString("base64"))!.signed, false);
  assert.equal(readSigned("not a transaction"), null);
});
