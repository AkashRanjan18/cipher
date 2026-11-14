/**
 * Real swaps: the order, the execution, and what a wallet actually holds.
 *
 * WHY THIS IS NOT lib/chain/jupiter.ts. That file QUOTES — `/build`, nothing
 * signed, nothing sent. This one moves money. Keeping them apart means a
 * search for everything that can spend a user's SOL returns one file.
 *
 * cipher: `/swap/v2/order` + `/execute`, where Jupiter builds and lands the
 * transaction and adds its own 10 bps (50 on a token under a day old).
 * lib/chain/jupiter.ts explains why `/build` is the cheaper door; it needs
 * cipher to assemble and submit the transaction itself, which needs an RPC
 * and a transaction library. Upgrade path: build + own submission, and
 * any fee rate. cipher's fee rides on this route as a Jupiter REFERRAL fee
 * (lib/live/gate.ts referralBps), of which Jupiter keeps a fifth; with no
 * JUP_REFERRAL_ACCOUNT set, no cipher fee is taken at all.
 *
 * Nothing here signs. The transaction comes back unsigned, the person's own
 * wallet signs it in their browser, and only then does `/execute` see it.
 */

const HOST = "https://api.jup.ag";
const LITE = "https://lite-api.jup.ag";

function host(): { base: string; headers: Record<string, string> } {
  const key = process.env.JUPITER_API_KEY;
  return key
    ? { base: HOST, headers: { Accept: "application/json", "x-api-key": key } }
    : { base: LITE, headers: { Accept: "application/json" } };
}

export interface LiveOrder {
  /** Base64, unsigned. Empty when Jupiter could not build one. */
  transaction: string;
  requestId: string;
  inAmount: string;
  outAmount: string;
  inUsd: number;
  outUsd: number;
  /** The total fee on this swap, in basis points. */
  feeBps: number;
  /** True when cipher's own fee is inside that total. */
  referralApplied: boolean;
  /** Why there is no transaction, in Jupiter's words. */
  error: string | null;
}

export async function liveOrder(req: {
  inputMint: string;
  outputMint: string;
  /** Base units of the input, as an integer string. */
  amount: string;
  taker: string;
  slippageBps?: number;
  /** cipher's fee: the referral account it lands in, and the rate. */
  referralAccount?: string | null;
  referralFeeBps?: number;
}): Promise<LiveOrder> {
  const params = new URLSearchParams({
    inputMint: req.inputMint,
    outputMint: req.outputMint,
    amount: req.amount,
    taker: req.taker,
  });
  if (req.slippageBps) params.set("slippageBps", String(req.slippageBps));
  if (req.referralAccount && req.referralFeeBps) {
    params.set("referralAccount", req.referralAccount);
    params.set("referralFee", String(req.referralFeeBps));
  }
  const { base, headers } = host();
  const res = await fetch(`${base}/swap/v2/order?${params}`, { headers, cache: "no-store" });
  const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok && !raw.errorMessage && !raw.error) {
    return blank(`Jupiter returned ${res.status}.`);
  }
  const error = raw.errorMessage ?? raw.error;
  return {
    transaction: typeof raw.transaction === "string" ? raw.transaction : "",
    requestId: String(raw.requestId ?? ""),
    inAmount: String(raw.inAmount ?? req.amount),
    outAmount: String(raw.outAmount ?? "0"),
    inUsd: Number(raw.inUsdValue ?? 0),
    outUsd: Number(raw.outUsdValue ?? 0),
    feeBps: Number(raw.feeBps ?? 0),
    /* Echoed back only when Jupiter actually applied cipher's fee. If the
       referral token account for the fee mint does not exist, the swap goes
       through WITHOUT it — so this, not the request, says what was charged. */
    referralApplied: typeof raw.referralAccount === "string" && raw.referralAccount.length > 0,
    error: error ? String(error) : null,
  };
}

function blank(error: string): LiveOrder {
  return { transaction: "", requestId: "", inAmount: "0", outAmount: "0", inUsd: 0, outUsd: 0, feeBps: 0, referralApplied: false, error };
}

export interface LiveResult {
  ok: boolean;
  signature: string | null;
  /** What actually moved, in base units — not what was quoted. */
  inAmount: string | null;
  outAmount: string | null;
  error: string | null;
}

export async function liveExecute(req: { signedTransaction: string; requestId: string }): Promise<LiveResult> {
  const { base, headers } = host();
  const res = await fetch(`${base}/swap/v2/execute`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(req),
    cache: "no-store",
  });
  const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const ok = raw.status === "Success";
  return {
    ok,
    signature: typeof raw.signature === "string" && raw.signature ? raw.signature : null,
    inAmount: raw.inputAmountResult == null ? null : String(raw.inputAmountResult),
    outAmount: raw.outputAmountResult == null ? null : String(raw.outputAmountResult),
    error: ok ? null : String(raw.error ?? raw.errorMessage ?? `Jupiter returned ${res.status}.`),
  };
}

export interface Holding {
  /** Base units, as an integer string. */
  amount: string;
  decimals: number;
}

export interface Holdings {
  /** Lamports of SOL. */
  lamports: string;
  tokens: Record<string, Holding>;
}

/**
 * What the wallet holds, from the chain.
 *
 * A mint can sit in more than one token account, so the accounts are summed:
 * "sell everything" has to mean everything.
 */
export async function holdings(address: string): Promise<Holdings> {
  const { base, headers } = host();
  const res = await fetch(`${base}/ultra/v1/holdings/${address}`, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`Jupiter holdings returned ${res.status}`);
  const raw = (await res.json()) as { amount?: unknown; tokens?: Record<string, unknown> };
  const tokens: Record<string, Holding> = {};
  for (const [mint, value] of Object.entries(raw.tokens ?? {})) {
    const accounts = (Array.isArray(value) ? value : [value]) as Record<string, unknown>[];
    let total = BigInt(0);
    let decimals = 0;
    for (const a of accounts) {
      if (!a || a.isFrozen === true) continue;
      try {
        total += BigInt(String(a.amount ?? "0"));
      } catch {
        continue;
      }
      decimals = Number(a.decimals ?? decimals);
    }
    if (total > BigInt(0)) tokens[mint] = { amount: total.toString(), decimals };
  }
  return { lamports: String(raw.amount ?? "0"), tokens };
}
