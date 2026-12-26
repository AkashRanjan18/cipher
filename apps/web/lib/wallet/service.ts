import { walletOf } from "../live/wallet.ts";
import { holdings } from "../live/jupiter.ts";
import { fetchPrices } from "../chain/prices.ts";
import { SOL_MINT } from "../chain/jupiter.ts";
import { accountInfo, balanceLamports, latestBlockhash, rpc, sendAndConfirm } from "./rpc.ts";
import { checkWithdraw, readTransfer, unsignedTransfer } from "./transfer.ts";
import { classify, type HistoryItem } from "./history.ts";

/**
 * The wallet screens' server side: balance, withdraw (build, then send),
 * history, and the balance check that guards Delete account.
 *
 * Every function starts from the signed-in user id and looks the wallet up
 * itself (walletOf reads Privy). A wallet address never comes from the
 * browser, so nobody can ask about, or move money from, a wallet that is not
 * theirs.
 */

const toB64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

export interface WalletBalance {
  address: string;
  sol: number;
  solUsd: number | null;
  /** The price of one SOL, so the browser can value an amount being typed. */
  solPrice: number | null;
  /** Every coin held, with its dollar value when Jupiter prices it. */
  tokens: { mint: string; amount: string; decimals: number; usd: number | null; priceUsd: number | null }[];
  totalUsd: number | null;
}

export async function walletBalance(userId: string): Promise<WalletBalance | null> {
  const address = await walletOf(userId);
  if (!address) return null;
  const held = await holdings(address);
  const mints = Object.keys(held.tokens);
  const prices = await fetchPrices([SOL_MINT, ...mints]).catch(() => new Map());
  const sol = Number(held.lamports) / 1e9;
  const solPrice = prices.get(SOL_MINT)?.usd ?? null;
  const tokens = mints.map((mint) => {
    const t = held.tokens[mint];
    const price = prices.get(mint)?.usd ?? null;
    const qty = Number(t.amount) / 10 ** t.decimals;
    return { mint, amount: t.amount, decimals: t.decimals, priceUsd: price, usd: price == null ? null : qty * price };
  });
  tokens.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
  const solUsd = solPrice == null ? null : sol * solPrice;
  const totalUsd = solUsd == null ? null : solUsd + tokens.reduce((n, t) => n + (t.usd ?? 0), 0);
  return { address, sol, solUsd, solPrice, tokens, totalUsd };
}

export type BuildResult =
  | { ok: true; transaction: string; from: string; to: string; lamports: number; feeLamports: number; leftLamports: number }
  | { ok: false; message: string };

/** Step 1: check everything against the chain NOW, and hand back an unsigned transfer. */
export async function buildWithdraw(userId: string, to: string, lamports: number): Promise<BuildResult> {
  const from = await walletOf(userId);
  if (!from) return { ok: false, message: "No Cipher wallet on this account yet." };
  const [balance, recipient, held, hash] = await Promise.all([
    balanceLamports(from),
    accountInfo(to).catch(() => null),
    holdings(from).catch(() => null),
    latestBlockhash(),
  ]);
  if (!recipient) return { ok: false, message: "Couldn't check that address on Solana just now. Nothing was sent. Try again." };
  const check = checkWithdraw({
    from,
    to,
    lamports,
    balanceLamports: balance,
    recipient,
    heldMints: held ? Object.keys(held.tokens) : [],
  });
  if (!check.ok) return check;
  return {
    ok: true,
    transaction: toB64(unsignedTransfer(from, to, lamports, hash.blockhash)),
    from,
    to,
    lamports,
    feeLamports: check.feeLamports,
    leftLamports: check.leftLamports,
  };
}

export type SendResult =
  | { status: "confirmed"; signature: string }
  | { status: "unknown"; signature: string }
  | { status: "failed"; message: string; signature?: string };

/**
 * Step 2: relay what the wallet signed, but only if it is still exactly a
 * SOL transfer from this person's wallet, and still passes every check.
 * The checks run twice on purpose: the balance or the recipient can change
 * in the seconds the person spent reading the confirm screen.
 */
export async function sendWithdraw(userId: string, signedB64: string): Promise<SendResult> {
  const owner = await walletOf(userId);
  if (!owner) return { status: "failed", message: "No Cipher wallet on this account." };
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(Buffer.from(signedB64, "base64"));
  } catch {
    return { status: "failed", message: "That transfer was damaged on the way. Nothing was sent." };
  }
  const read = readTransfer(bytes, owner);
  if (!read.ok) return { status: "failed", message: "That isn't a plain SOL transfer from your wallet, so Cipher won't send it." };
  const [balance, recipient, held] = await Promise.all([
    balanceLamports(owner),
    accountInfo(read.to).catch(() => null),
    holdings(owner).catch(() => null),
  ]);
  if (!recipient) return { status: "failed", message: "Couldn't check the address on Solana just now. Nothing was sent." };
  const check = checkWithdraw({
    from: owner,
    to: read.to,
    lamports: read.lamports,
    balanceLamports: balance,
    recipient,
    heldMints: held ? Object.keys(held.tokens) : [],
  });
  if (!check.ok) return { status: "failed", message: `${check.message} Nothing was sent.` };
  const sent = await sendAndConfirm(signedB64);
  if (sent.status === "failed") {
    console.error("[cipher] withdraw failed:", userId, sent.message);
    return sent;
  }
  console.log("[cipher] withdraw", sent.status, userId, read.lamports, "->", read.to, sent.signature);
  return sent;
}

/** The newest 20 transactions, and a cursor for the next 20. */
export async function walletHistory(userId: string, before?: string): Promise<{ items: HistoryItem[]; next: string | null } | null> {
  const address = await walletOf(userId);
  if (!address) return null;
  const sigs = await rpc<{ signature: string }[]>("getSignaturesForAddress", [
    address,
    { limit: 20, ...(before ? { before } : {}), commitment: "confirmed" },
  ]);
  const items: HistoryItem[] = [];
  // Five at a time: the public RPC rate-limits a burst of twenty.
  for (let i = 0; i < sigs.length; i += 5) {
    const batch = await Promise.all(
      sigs.slice(i, i + 5).map((s) =>
        rpc<Parameters<typeof classify>[0] | null>("getTransaction", [
          s.signature,
          { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
        ]).catch(() => null),
      ),
    );
    for (const tx of batch) {
      const item = tx ? classify(tx, address) : null;
      if (item) items.push(item);
    }
  }
  return { items, next: sigs.length === 20 ? sigs[sigs.length - 1].signature : null };
}

/**
 * What Delete account refuses on. Anything above dust: deleting the login
 * also deletes the only way into that wallet, so money left in it is lost.
 */
export async function fundsLeft(userId: string): Promise<{ sol: number; coins: number } | null> {
  const address = await walletOf(userId);
  if (!address) return { sol: 0, coins: 0 };
  try {
    const held = await holdings(address);
    return { sol: Number(held.lamports) / 1e9, coins: Object.keys(held.tokens).length };
  } catch {
    return null;
  }
}
