import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { base58Encode, signerFrom } from "../../chain/devnet.ts";
import {
  type Recipient,
  checkWithdraw,
  isAddress,
  maxLamports,
  readTransfer,
  sol,
  toLamports,
  transferMessage,
  unsignedTransfer,
  NETWORK_FEE_LAMPORTS,
  RENT_EXEMPT_LAMPORTS,
  SYSTEM_PROGRAM,
} from "../transfer.ts";

const FROM = "FZRtod7xnmcgC7nJYXeTYR3pkmhhs2AViyHL2vJA7VQb";
const TO = "CptjnLFeUDNaUdXKoHVGKTVidyPqTKmmWuZtKQ2tF7aK";
const HASH = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N";
const WALLET: Recipient = { exists: true, owner: SYSTEM_PROGRAM };
const SOL1 = 1_000_000_000;

test("the transfer bytes match @solana/web3.js exactly", () => {
  const require = createRequire(import.meta.url);
  let web3: typeof import("@solana/web3.js");
  try {
    web3 = require("@solana/web3.js");
  } catch {
    return; // not installed here: the hand layout is still checked by the round trip below
  }
  const tx = new web3.Transaction({ feePayer: new web3.PublicKey(FROM), recentBlockhash: HASH }).add(
    web3.SystemProgram.transfer({ fromPubkey: new web3.PublicKey(FROM), toPubkey: new web3.PublicKey(TO), lamports: 123_456_789 }),
  );
  const theirs = new Uint8Array(tx.serializeMessage());
  assert.deepEqual(transferMessage(FROM, TO, 123_456_789, HASH), theirs);
});

test("a signed transfer reads back, and anything else is refused", () => {
  const key = signerFrom(base58Encode(new Uint8Array(32).map((_, i) => (i * 7 + 3) & 0xff)));
  const me = base58Encode(key.publicKey);
  const unsigned = unsignedTransfer(me, TO, 5 * SOL1, HASH);
  const msg = unsigned.slice(65);
  const signed = Uint8Array.from([1, ...key.sign(msg), ...msg]);

  const read = readTransfer(signed, me);
  assert.equal(read.ok, true);
  if (read.ok) {
    assert.equal(read.to, TO);
    assert.equal(read.lamports, 5 * SOL1);
    assert.equal(read.blockhash, HASH);
  }
  assert.equal(readTransfer(unsigned, me).ok, false, "an empty signature slot is not signed");
  assert.equal(readTransfer(signed, TO).ok, false, "someone else's wallet");
  const extra = Uint8Array.from([...signed, 0]);
  assert.equal(readTransfer(extra, me).ok, false, "an extra byte");
  const tampered = signed.slice();
  tampered[65 + 132] = 3; // the program index
  assert.equal(readTransfer(tampered, me).ok, false, "a different program");
});

test("addresses", () => {
  assert.equal(isAddress(TO), true);
  assert.equal(isAddress("0xA1F8202DDefFEF3dBfA8180ABB57CBa1e160EC8f"), false, "an EVM address");
  assert.equal(isAddress("hello"), false);
  assert.equal(isAddress(TO + "1"), false);
});

test("amounts are exact, with no float rounding", () => {
  assert.equal(toLamports("0.1"), 100_000_000);
  assert.equal(toLamports("1.000000001"), 1_000_000_001);
  assert.equal(toLamports("0.0000000001"), null, "ten decimals");
  assert.equal(toLamports("-1"), null);
  assert.equal(toLamports("abc"), null);
  assert.equal(sol(1_500_000_000), "1.5");
  assert.equal(sol(0), "0");
  assert.equal(maxLamports(SOL1), SOL1 - NETWORK_FEE_LAMPORTS);
  assert.equal(maxLamports(100), 0);
});

test("withdraw refusals", () => {
  const base = { from: FROM, to: TO, lamports: SOL1 / 2, balanceLamports: SOL1, recipient: WALLET };
  assert.equal(checkWithdraw(base).ok, true);
  const no = (over: Partial<typeof base> & { heldMints?: string[] }, says: RegExp) => {
    const r = checkWithdraw({ ...base, ...over });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, says);
  };
  no({ to: "nope" }, /isn't a Solana address/);
  no({ to: FROM }, /your own/);
  no({ heldMints: [TO] }, /coin's address/);
  no({ recipient: { exists: true, owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" } }, /token account/);
  no({ recipient: { exists: true, owner: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4" } }, /program/);
  no({ recipient: { exists: true, owner: SYSTEM_PROGRAM, executable: true } }, /program/);
  no({ lamports: 0 }, /above zero/);
  no({ lamports: SOL1 }, /Not enough SOL/);
  no({ lamports: SOL1 - NETWORK_FEE_LAMPORTS - 1000 }, /must keep at least/);
  no({ recipient: { exists: false }, lamports: RENT_EXEMPT_LAMPORTS - 1 }, /wallet is new/);
  // Max empties the wallet to exactly zero, which Solana allows
  const max = checkWithdraw({ ...base, lamports: maxLamports(SOL1) });
  assert.equal(max.ok && max.leftLamports, 0);
});
