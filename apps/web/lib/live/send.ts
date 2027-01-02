/**
 * Land a signed swap and read back what actually moved.
 *
 * Jupiter's /execute did this for /order transactions. A /build transaction
 * has no requestId, so cipher sends it itself:
 *
 *   1. sendTransaction WITH preflight. The node simulates first, so a swap
 *      that would fail is refused here and costs the person nothing.
 *   2. Rebroadcast every 1.5s with preflight off until it confirms or its
 *      blockhash expires. A dropped packet is the commonest reason a swap
 *      "hangs"; resending the same signed bytes can never make it land twice.
 *   3. Read the landed transaction and take the amounts from its balance
 *      changes: what the chain says moved, never what was quoted.
 *
 * cipher: one RPC (Helius) plus any in SEND_RPC_URLS. Upgrade path: a
 * staked sender when landing time under load is measured to need it.
 */

function rpcs(): string[] {
  const key = process.env.HELIUS_API_KEY;
  const extra = (process.env.SEND_RPC_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("https://"));
  return [...(key ? [`https://mainnet.helius-rpc.com/?api-key=${key}`] : []), ...extra];
}

async function rpc<T>(url: string, method: string, params: unknown[], timeoutMs = 8000): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = (await res.json()) as { result?: T; error?: { message?: string; data?: { logs?: string[] } } };
  if (j.error) {
    const logs = j.error.data?.logs ?? [];
    const err = new Error(j.error.message ?? "rpc error") as Error & { logs?: string[] };
    err.logs = logs;
    throw err;
  }
  return j.result as T;
}

export interface Landed {
  ok: boolean;
  signature: string | null;
  /** Set when the chain gave an answer either way. False means "can't say". */
  known: boolean;
  /** The wallet's balance changes, in base units, positive = received. */
  lamportsDelta: bigint | null;
  tokenDelta: bigint | null;
  /** The network fee the wallet paid, lamports. */
  networkFee: bigint | null;
  error: string | null;
}

/** A failed preflight, in words a person can act on. */
function why(e: unknown): string {
  const err = e as Error & { logs?: string[] };
  const text = `${err.message ?? ""} ${(err.logs ?? []).join(" ")}`;
  if (/slippage|0x1771|6001|ExceededSlippage|SlippageToleranceExceeded/i.test(text)) return "the price moved more than the slippage allows";
  if (/insufficient (lamports|funds)|0x1\b/i.test(text)) return "the wallet does not hold enough SOL for the trade and its network fee";
  if (/blockhash not found|BlockhashNotFound/i.test(text)) return "the quote went stale before it was sent";
  return "the network refused it when it was checked before sending";
}

export async function sendAndConfirm(req: {
  signedTransaction: string;
  wallet: string;
  mint: string;
  lastValidBlockHeight: number;
  /** Stop waiting after this long even if the blockhash is still live. */
  maxWaitMs?: number;
}): Promise<Landed> {
  const urls = rpcs();
  if (urls.length === 0) return { ok: false, signature: null, known: true, lamportsDelta: null, tokenDelta: null, networkFee: null, error: "no sender is configured" };
  const [primary, ...others] = urls;
  const opts = { encoding: "base64", preflightCommitment: "processed", maxRetries: 0 };

  let signature: string;
  try {
    signature = await rpc<string>(primary, "sendTransaction", [req.signedTransaction, { ...opts, skipPreflight: false }]);
  } catch (e) {
    /* Refused at preflight: nothing was sent, so this is a clean no. */
    return { ok: false, signature: null, known: true, lamportsDelta: null, tokenDelta: null, networkFee: null, error: why(e) };
  }
  const blast = () => {
    for (const url of urls) rpc(url, "sendTransaction", [req.signedTransaction, { ...opts, skipPreflight: true }], 4000).catch(() => {});
  };
  for (const url of others) rpc(url, "sendTransaction", [req.signedTransaction, { ...opts, skipPreflight: true }], 4000).catch(() => {});

  const started = Date.now();
  const deadline = started + (req.maxWaitMs ?? 45_000);
  let lastBlast = started;
  let status: { err: unknown; confirmationStatus?: string } | null = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const s = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>(primary, "getSignatureStatuses", [[signature]], 4000);
      status = s.value[0];
    } catch {
      status = null;
    }
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized" || status.err)) break;
    if (Date.now() - lastBlast > 1500) {
      lastBlast = Date.now();
      blast();
      try {
        const height = await rpc<number>(primary, "getBlockHeight", [{ commitment: "confirmed" }], 4000);
        if (height > req.lastValidBlockHeight) {
          /* Past its blockhash and not seen: it can never land now. */
          const last = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>(primary, "getSignatureStatuses", [[signature], { searchTransactionHistory: true }], 4000).catch(() => null);
          status = last?.value[0] ?? null;
          if (!status) return { ok: false, signature, known: true, lamportsDelta: null, tokenDelta: null, networkFee: null, error: "it expired before the network took it" };
          break;
        }
      } catch {
        /* keep waiting */
      }
    }
  }
  if (!status) return { ok: false, signature, known: false, lamportsDelta: null, tokenDelta: null, networkFee: null, error: "no confirmation came back in time" };
  if (status.err) {
    return { ok: false, signature, known: true, lamportsDelta: null, tokenDelta: null, networkFee: null, error: "it landed and failed on-chain, most often because the price moved past the slippage" };
  }
  const moved = await balanceChanges(primary, signature, req.wallet, req.mint);
  return { ok: true, signature, known: true, ...moved, error: null };
}

/** What the wallet's SOL and coin balances did in one transaction. */
async function balanceChanges(url: string, signature: string, wallet: string, mint: string): Promise<{ lamportsDelta: bigint | null; tokenDelta: bigint | null; networkFee: bigint | null }> {
  type Bal = { owner?: string; mint: string; uiTokenAmount: { amount: string } };
  for (let i = 0; i < 6; i++) {
    try {
      const tx = await rpc<{ meta: { fee: number; preBalances: number[]; postBalances: number[]; preTokenBalances?: Bal[]; postTokenBalances?: Bal[] } } | null>(
        url,
        "getTransaction",
        [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
        5000,
      );
      if (tx?.meta) {
        const sum = (list: Bal[] | undefined) =>
          (list ?? []).filter((b) => b.owner === wallet && b.mint === mint).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), BigInt(0));
        return {
          /* Index 0 is the fee payer, which cipher's builder makes the wallet. */
          lamportsDelta: BigInt(tx.meta.postBalances[0]) - BigInt(tx.meta.preBalances[0]),
          tokenDelta: sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances),
          networkFee: BigInt(tx.meta.fee),
        };
      }
    } catch {
      /* not indexed yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { lamportsDelta: null, tokenDelta: null, networkFee: null };
}
