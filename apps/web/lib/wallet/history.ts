/**
 * HISTORY: what moved in and out of the person's wallet, read from the chain.
 *
 * The chain is the one source that cannot disagree with itself: a deposit
 * from Phantom, a withdrawal, and a Jupiter swap all land in the same list
 * whether cipher saw them happen or not. Paper trades never touch the chain
 * and so are not here; they live on the profile.
 *
 * Pure: hand it a `getTransaction` (jsonParsed) result and the wallet.
 */

export const WSOL = "So11111111111111111111111111111111111111112";

export interface TokenChange {
  mint: string;
  /** Raw units, signed, as a string: token amounts overflow a double. */
  amount: string;
  decimals: number;
}

export type HistoryKind = "deposit" | "withdrawal" | "trade" | "received" | "sent" | "failed";

export interface HistoryItem {
  signature: string;
  /** Unix seconds, or null when the node did not say. */
  at: number | null;
  kind: HistoryKind;
  /** Net SOL in or out in lamports, the network fee taken out of it. */
  lamports: number;
  feeLamports: number;
  tokens: TokenChange[];
}

interface ParsedTx {
  blockTime?: number | null;
  meta: {
    err: unknown;
    fee: number;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  } | null;
  transaction: { signatures: string[]; message: { accountKeys: ({ pubkey: string } | string)[] } };
}

interface TokenBalance {
  owner?: string;
  mint: string;
  uiTokenAmount: { amount: string; decimals: number };
}

/** Below this a SOL change is rent dust or a fee, not something the person did. */
const DUST_LAMPORTS = 10_000;

export function classify(tx: ParsedTx, wallet: string): HistoryItem | null {
  const meta = tx.meta;
  if (!meta) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  const i = keys.indexOf(wallet);
  const signature = tx.transaction.signatures[0];
  const payer = i === 0;
  const feeLamports = payer ? meta.fee : 0;

  // The SOL that moved, with the fee put back so a 0.5 SOL withdrawal reads 0.5, not 0.500005.
  let lamports = i >= 0 ? meta.postBalances[i] - meta.preBalances[i] + feeLamports : 0;

  const byMint = new Map<string, { delta: bigint; decimals: number }>();
  const add = (list: TokenBalance[] | undefined, sign: bigint) => {
    for (const b of list ?? []) {
      if (b.owner !== wallet) continue;
      const cur = byMint.get(b.mint) ?? { delta: BigInt(0), decimals: b.uiTokenAmount.decimals };
      cur.delta += sign * BigInt(b.uiTokenAmount.amount);
      byMint.set(b.mint, cur);
    }
  };
  add(meta.postTokenBalances, BigInt(1));
  add(meta.preTokenBalances, -BigInt(1));

  // Wrapped SOL is SOL: Jupiter wraps and unwraps inside one swap.
  const wsol = byMint.get(WSOL);
  if (wsol) {
    lamports += Number(wsol.delta);
    byMint.delete(WSOL);
  }
  const tokens: TokenChange[] = [...byMint]
    .filter(([, v]) => v.delta !== BigInt(0))
    .map(([mint, v]) => ({ mint, amount: v.delta.toString(), decimals: v.decimals }));

  if (meta.err) return { signature, at: tx.blockTime ?? null, kind: "failed", lamports: 0, feeLamports, tokens: [] };

  const solMoved = Math.abs(lamports) >= DUST_LAMPORTS;
  if (!solMoved) lamports = 0;
  const ins = tokens.filter((t) => !t.amount.startsWith("-")).length + (lamports > 0 ? 1 : 0);
  const outs = tokens.filter((t) => t.amount.startsWith("-")).length + (lamports < 0 ? 1 : 0);

  let kind: HistoryKind;
  if (ins > 0 && outs > 0) kind = "trade";
  else if (tokens.length === 0 && lamports > 0) kind = "deposit";
  else if (tokens.length === 0 && lamports < 0) kind = "withdrawal";
  else if (ins > 0) kind = "received";
  else if (outs > 0) kind = "sent";
  else return null; // fee-only: an account closed, a failed attempt elsewhere, nothing the person moved

  return { signature, at: tx.blockTime ?? null, kind, lamports, feeLamports, tokens };
}
