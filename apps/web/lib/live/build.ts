/**
 * A real swap where cipher keeps its whole fee.
 *
 * WHY NOT /order ANY MORE. Jupiter's /swap/v2/order carries cipher's fee as a
 * referral fee: Jupiter keeps a fifth of it and only accepts 50-255 bps, so a
 * $10 trade could never pay the $1 the schedule says. /swap/v2/build returns
 * the route as bare instructions and, in Jupiter's own words, "Jupiter does
 * not charge swap fees on /build". cipher assembles the transaction itself
 * and adds its fee as a plain SOL transfer to the fee wallet, inside the same
 * transaction: the swap and the fee land together or not at all.
 *
 * Nothing here signs or sends. The transaction goes back unsigned, the
 * person's wallet signs it, and lib/live/send.ts lands it.
 *
 * THE TICKET. The browser hands the signed transaction back, and a browser
 * can be made to hand back anything. So the message cipher built is sealed
 * with an HMAC here, and the execute route refuses any transaction whose
 * message is not byte-for-byte the one sealed: nobody can strip the fee, swap
 * the route, or use cipher's sender for a transaction cipher did not build.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  AddressLookupTableAccount,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const HOST = "https://api.jup.ag";
const LITE = "https://lite-api.jup.ag";

/** cipher's fee wallet. Its key is kept outside the repo; only the address lives here. */
export const FEE_WALLET = "FZRtod7xnmcgC7nJYXeTYR3pkmhhs2AViyHL2vJA7VQb";

interface RawIx {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}

export interface BuildResponse {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  priceImpactPct?: string;
  computeBudgetInstructions?: RawIx[] | null;
  setupInstructions?: RawIx[] | null;
  swapInstruction: RawIx;
  cleanupInstruction?: RawIx | null;
  otherInstructions?: RawIx[] | null;
  tipInstruction?: RawIx | null;
  addressesByLookupTableAddress?: Record<string, string[]> | null;
  blockhashWithMetadata: { blockhash: number[]; lastValidBlockHeight: number };
}

export async function fetchBuild(req: {
  inputMint: string;
  outputMint: string;
  amount: string;
  taker: string;
  slippageBps?: number;
}): Promise<{ build: BuildResponse | null; error: string | null }> {
  const key = process.env.JUPITER_API_KEY;
  const params = new URLSearchParams({
    inputMint: req.inputMint,
    outputMint: req.outputMint,
    amount: req.amount,
    taker: req.taker,
    /* Pinned: the default flips to version 1 on 1 Feb 2027 and this file
       compiles version 0 messages. */
    transactionVersion: "0",
    slippageBps: req.slippageBps && req.slippageBps > 0 ? String(Math.min(5000, Math.round(req.slippageBps))) : "rtse",
    /* Landing first is the product; a few thousand lamports of priority is
       the cheapest speed there is. */
    computeUnitPricePercentile: "high",
  });
  const res = await fetch(`${key ? HOST : LITE}/swap/v2/build?${params}`, {
    headers: key ? { Accept: "application/json", "x-api-key": key } : { Accept: "application/json" },
    cache: "no-store",
  });
  const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !raw.swapInstruction || !raw.blockhashWithMetadata) {
    return { build: null, error: String(raw.errorMessage ?? raw.error ?? raw.message ?? `Jupiter returned ${res.status}`) };
  }
  return { build: raw as unknown as BuildResponse, error: null };
}

const ix = (r: RawIx) =>
  new TransactionInstruction({
    programId: new PublicKey(r.programId),
    keys: r.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(r.data, "base64"),
  });

/**
 * Jupiter's route plus cipher's fee, as one unsigned version 0 transaction.
 *
 * The fee transfer goes AFTER the cleanup instruction: on a sell the SOL
 * arrives wrapped and the cleanup unwraps it, so only after cleanup is the
 * SOL the fee is paid from actually in the wallet. On a buy the order does
 * not matter and one rule is simpler than two.
 */
export function assemble(build: BuildResponse, taker: string, feeLamports: bigint, feeWallet = FEE_WALLET): { transaction: Uint8Array; message: Uint8Array } {
  const payer = new PublicKey(taker);
  const instructions: TransactionInstruction[] = [
    ...(build.computeBudgetInstructions ?? []).map(ix),
    ...(build.setupInstructions ?? []).map(ix),
    ix(build.swapInstruction),
    ...(build.cleanupInstruction ? [ix(build.cleanupInstruction)] : []),
  ];
  if (feeLamports > BigInt(0)) {
    instructions.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: new PublicKey(feeWallet), lamports: feeLamports }));
  }
  instructions.push(...(build.otherInstructions ?? []).map(ix));

  const tables = Object.entries(build.addressesByLookupTableAddress ?? {}).map(
    ([key, addresses]) =>
      new AddressLookupTableAccount({
        key: new PublicKey(key),
        state: {
          deactivationSlot: BigInt("18446744073709551615"),
          lastExtendedSlot: 0,
          lastExtendedSlotStartIndex: 0,
          addresses: addresses.map((a) => new PublicKey(a)),
        },
      }),
  );
  /* A blockhash is 32 bytes in the same base58 as an address. */
  const recentBlockhash = new PublicKey(Uint8Array.from(build.blockhashWithMetadata.blockhash)).toBase58();
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash, instructions }).compileToV0Message(tables);
  const tx = new VersionedTransaction(message);
  return { transaction: tx.serialize(), message: message.serialize() };
}

/** What the execute route needs to know about a transaction cipher built, sealed. */
export interface Ticket {
  /** sha256 of the message, hex. */
  msg: string;
  wallet: string;
  mint: string;
  side: "buy" | "sell";
  /** Lamports into the swap on a buy, coin base units on a sell. */
  swapIn: string;
  quotedOut: string;
  feeLamports: string;
  /** cipher's fee as a share of the trade, for the execution report. */
  feeBps: number;
  usd: number;
  lastValidBlockHeight: number;
  /** Milliseconds; a ticket is worthless after its blockhash is anyway. */
  exp: number;
}

function secret(): string {
  const s = process.env.CRON_SECRET ?? process.env.JUP_SESSION_KEY ?? "";
  if (s.length < 16) throw new Error("no ticket secret configured");
  return `cipher-live-ticket:${s}`;
}

export const messageHash = (message: Uint8Array) => createHash("sha256").update(message).digest("hex");

export function sealTicket(t: Ticket): string {
  const body = Buffer.from(JSON.stringify(t)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

/** The ticket, if it is genuine, unexpired, and seals exactly this message. */
export function openTicket(token: string, message: Uint8Array, now = Date.now()): Ticket | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", secret()).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let t: Ticket;
  try {
    t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Ticket;
  } catch {
    return null;
  }
  if (!(t.exp > now)) return null;
  if (t.msg !== messageHash(message)) return null;
  return t;
}

/** The message bytes and the payer of a signed transaction, or null if it does not parse. */
export function readSigned(b64: string): { message: Uint8Array; payer: string; signed: boolean } | null {
  try {
    const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
    const payer = tx.message.staticAccountKeys[0]?.toBase58() ?? "";
    const signed = tx.signatures.length > 0 && tx.signatures[0].some((b) => b !== 0);
    return { message: tx.message.serialize(), payer, signed };
  } catch {
    return null;
  }
}
