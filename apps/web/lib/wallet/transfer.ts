import { base58Decode, base58Encode } from "./base58.ts";

/**
 * WITHDRAW: moving SOL out of the person's own wallet.
 *
 * Built by hand, like the devnet Memo in lib/chain/devnet.ts, because the
 * Solana SDK is exactly the package set CLAUDE.md's Privy trap warns about.
 * A SOL transfer is one instruction to the System Program, so the whole
 * transaction is ~150 bytes we can lay out and read back ourselves.
 *
 * Everything here is pure: no network, no clock. The route fetches the
 * balance, the recipient's account and a blockhash, and hands them in. That
 * is what lets the refusals below be tested one by one.
 *
 * cipher never signs this. The person's embedded wallet does, in Privy's
 * window, so the money never passes through anything cipher holds.
 */

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const LAMPORTS_PER_SOL = 1_000_000_000;
/** One signature on a legacy transaction, with no priority fee. */
export const NETWORK_FEE_LAMPORTS = 5_000;
/**
 * The smallest balance a plain account may hold: rent exemption for zero
 * bytes of data. Solana refuses a transfer that leaves the SENDER between
 * 0 and this, or creates a RECIPIENT with less than this.
 */
export const RENT_EXEMPT_LAMPORTS = 890_880;

const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PE2vyF7JPSLNfS5X",
]);

/** What the chain says about the address someone typed. */
export interface Recipient {
  /** No account at that address yet: a brand-new wallet, which is fine. */
  exists: boolean;
  owner?: string;
  executable?: boolean;
}

export type WithdrawCheck =
  | { ok: true; lamports: number; feeLamports: number; leftLamports: number }
  | { ok: false; message: string };

export function isAddress(text: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return false;
  try {
    return base58Decode(text).length === 32;
  } catch {
    return false;
  }
}

/**
 * Every refusal, in the order a person would want to hear them.
 *
 * The token-account refusal is the one that saves money: people paste a
 * coin's mint or their token account instead of a wallet, and SOL sent to a
 * token account is not spendable by anyone through a normal wallet.
 */
export function checkWithdraw(req: {
  from: string;
  to: string;
  lamports: number;
  balanceLamports: number;
  recipient: Recipient;
  /** Mints the person holds, so a pasted mint is caught even before the chain says so. */
  heldMints?: string[];
}): WithdrawCheck {
  const { from, to, lamports, balanceLamports, recipient } = req;
  if (!isAddress(to)) return { ok: false, message: "That isn't a Solana address. Check it and paste it again." };
  if (to === from) return { ok: false, message: "That's your own Cipher wallet. Paste the address you want to send to." };
  if (to === SYSTEM_PROGRAM) return { ok: false, message: "That's a system address, not a wallet." };
  if (req.heldMints?.includes(to)) {
    return { ok: false, message: "That's a coin's address (its mint), not a wallet. Sending there would lose the SOL." };
  }
  if (recipient.executable) return { ok: false, message: "That's a program, not a wallet. Sending there would lose the SOL." };
  if (recipient.exists && recipient.owner && TOKEN_PROGRAMS.has(recipient.owner)) {
    return {
      ok: false,
      message: "That's a token account or a coin's address, not a wallet. Paste the wallet address instead.",
    };
  }
  if (recipient.exists && recipient.owner && recipient.owner !== SYSTEM_PROGRAM) {
    return { ok: false, message: "That address belongs to a program, not a person's wallet. Sending there could lose the SOL." };
  }
  if (!Number.isSafeInteger(lamports) || lamports <= 0) return { ok: false, message: "Enter an amount above zero." };

  const left = balanceLamports - lamports - NETWORK_FEE_LAMPORTS;
  if (left < 0) {
    return {
      ok: false,
      message: `Not enough SOL. You have ${sol(balanceLamports)} SOL and this needs ${sol(lamports + NETWORK_FEE_LAMPORTS)} including the network fee.`,
    };
  }
  if (left > 0 && left < RENT_EXEMPT_LAMPORTS) {
    return {
      ok: false,
      message: `Solana won't leave ${sol(left)} SOL behind: a wallet must keep at least ${sol(RENT_EXEMPT_LAMPORTS)} SOL or be emptied. Send less, or press Max.`,
    };
  }
  if (!recipient.exists && lamports < RENT_EXEMPT_LAMPORTS) {
    return {
      ok: false,
      message: `That wallet is new, and Solana needs at least ${sol(RENT_EXEMPT_LAMPORTS)} SOL to open it. Send more.`,
    };
  }
  return { ok: true, lamports, feeLamports: NETWORK_FEE_LAMPORTS, leftLamports: left };
}

/** Max: everything minus the fee, so the wallet ends at exactly zero, which Solana allows. */
export function maxLamports(balanceLamports: number): number {
  return Math.max(0, balanceLamports - NETWORK_FEE_LAMPORTS);
}

export function sol(lamports: number): string {
  return (lamports / LAMPORTS_PER_SOL).toFixed(9).replace(/\.?0+$/, "") || "0";
}

/** "0.5" -> 500000000, exactly, with no float rounding: string arithmetic only. */
export function toLamports(text: string): number | null {
  const m = /^\s*(\d+)(?:\.(\d{0,9}))?\s*$/.exec(text);
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(9, "0"));
  const n = whole * LAMPORTS_PER_SOL + frac;
  return Number.isSafeInteger(n) ? n : null;
}

function shortVec(n: number): number[] {
  const out: number[] = [];
  for (;;) {
    const low = n & 0x7f;
    n >>= 7;
    if (n === 0) {
      out.push(low);
      return out;
    }
    out.push(low | 0x80);
  }
}

function u64le(n: number): number[] {
  const out: number[] = [];
  let v = BigInt(n);
  for (let i = 0; i < 8; i++) {
    out.push(Number(v & BigInt(0xff)));
    v >>= BigInt(8);
  }
  return out;
}

/**
 * The unsigned legacy transaction, with an empty signature slot for the
 * wallet to fill.
 *
 *   header       1 signature, 0 read-only signed, 1 read-only unsigned
 *   accounts     [from (signer, writable), to (writable), System Program]
 *   instruction  program 2, accounts [0, 1], data = u32 2 (Transfer) + u64 lamports
 */
export function transferMessage(from: string, to: string, lamports: number, blockhash: string): Uint8Array {
  return Uint8Array.from([
    1, 0, 1,
    ...shortVec(3),
    ...base58Decode(from),
    ...base58Decode(to),
    ...base58Decode(SYSTEM_PROGRAM),
    ...base58Decode(blockhash),
    ...shortVec(1),
    2,
    ...shortVec(2), 0, 1,
    ...shortVec(12),
    2, 0, 0, 0,
    ...u64le(lamports),
  ]);
}

export function unsignedTransfer(from: string, to: string, lamports: number, blockhash: string): Uint8Array {
  return Uint8Array.from([...shortVec(1), ...new Array(64).fill(0), ...transferMessage(from, to, lamports, blockhash)]);
}

/**
 * Read a SIGNED transaction back and say whether it is exactly a SOL transfer
 * from `owner`, and nothing else.
 *
 * The send route relays only what passes this. Without it, /withdraw/send
 * would be an open relay: anything the person's wallet signed, in any shape,
 * pushed to the chain with cipher's name on the request. The message bytes
 * must equal the ones we would build from the decoded fields, so an extra
 * instruction, account or flag cannot hide inside.
 */
export function readTransfer(
  signed: Uint8Array,
  owner: string,
): { ok: true; to: string; lamports: number; blockhash: string; signature: string } | { ok: false; message: string } {
  if (signed.length < 1 + 64 + 3) return { ok: false, message: "not a transaction" };
  if (signed[0] !== 1) return { ok: false, message: "expected exactly one signature" };
  const sig = signed.slice(1, 65);
  if (sig.every((b) => b === 0)) return { ok: false, message: "not signed" };
  const message = signed.slice(65);
  // [3 header][1 count][3 x 32 keys][32 blockhash] = 132 bytes before the instruction
  if (message.length !== 3 + 1 + 96 + 32 + 1 + 1 + 3 + 1 + 12) return { ok: false, message: "not a plain SOL transfer" };
  const from = base58Encode(message.slice(4, 36));
  const to = base58Encode(message.slice(36, 68));
  const blockhash = base58Encode(message.slice(100, 132));
  const data = message.slice(message.length - 8);
  let lamports = BigInt(0);
  for (let i = 7; i >= 0; i--) lamports = (lamports << BigInt(8)) | BigInt(data[i]);
  if (from !== owner) return { ok: false, message: "signed by a different wallet" };
  if (lamports > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, message: "amount out of range" };
  const rebuilt = transferMessage(from, to, Number(lamports), blockhash);
  if (rebuilt.length !== message.length || rebuilt.some((b, i) => b !== message[i])) {
    return { ok: false, message: "not a plain SOL transfer" };
  }
  return { ok: true, to, lamports: Number(lamports), blockhash, signature: base58Encode(sig) };
}
