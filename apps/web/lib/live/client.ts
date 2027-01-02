/**
 * The browser's half of a real swap: ask, sign, send.
 *
 * THE SIGNER IS REGISTERED, NOT IMPORTED. Signing needs Privy's Solana
 * module, which CLAUDE.md records as the import that once blanked the whole
 * app. components/live/live-signer.tsx is the only file that touches it, it
 * is loaded on demand for people in the real-money beta, and it hands its
 * one function to `setSigner`. Everyone else never downloads it.
 */

export type Signer = (transaction: Uint8Array) => Promise<Uint8Array>;

let signer: Signer | null = null;
export function setSigner(s: Signer | null): void {
  signer = s;
}
export function hasSigner(): boolean {
  return signer !== null;
}

export interface LiveAccount {
  live: boolean;
  userId?: string;
  address?: string;
  sol?: number;
  solUsd?: number | null;
  capUsd?: number;
  tokens?: Record<string, { amount: string; decimals: number }>;
  error?: string;
  /** The server never answered: not "paper", just not known. */
  unknown?: true;
}

function auth(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchLiveAccount(token: string | null): Promise<LiveAccount> {
  try {
    const res = await fetch("/api/live/account", { headers: auth(token), cache: "no-store" });
    return (await res.json()) as LiveAccount;
  } catch {
    return { live: false, unknown: true };
  }
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** Sign a base64 transaction with this tab's wallet, or null if it would not. */
export async function signBase64(b64: string): Promise<string | null> {
  if (!signer) return null;
  try {
    return toB64(await signer(fromB64(b64)));
  } catch {
    return null;
  }
}

export type LiveOutcome =
  | { kind: "refused"; message: string }
  | { kind: "filled"; signature: string; usd: number; feeUsd: number; outQty: number; outBase: string }
  /* Signed and sent, and no answer came back. Neither a fill nor a refusal. */
  | { kind: "unknown"; message: string };

export async function liveSwap(req: {
  mint: string;
  label: string;
  side: "buy" | "sell";
  amount: { kind: string; value: number };
  slippageBps?: number;
  said: string;
  token: string | null;
}): Promise<LiveOutcome> {
  if (!signer) return { kind: "refused", message: "Your wallet has not loaded in this tab, so nothing was traded. Reload the page and try again." };

  let order: {
    refusal?: string;
    error?: string;
    transaction?: string;
    requestId?: string;
    ticket?: string;
    usd?: number;
    out?: number;
    outDecimals?: number;
    feeUsd?: number;
    outBase?: string;
    feeBps?: number;
    cipherFee?: boolean;
  };
  try {
    const res = await fetch("/api/live/order", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(req.token) },
      body: JSON.stringify({
        mint: req.mint,
        label: req.label,
        side: req.side,
        amount: req.amount,
        slippageBps: req.slippageBps,
      }),
    });
    order = await res.json();
  } catch {
    return { kind: "refused", message: "I couldn't reach cipher just now. Nothing was traded." };
  }
  if (order.refusal) return { kind: "refused", message: order.refusal };
  if (!order.transaction || (!order.requestId && !order.ticket)) {
    return { kind: "refused", message: `Not placed (${order.error ?? "no order came back"}). Nothing was traded.` };
  }

  const startedAt = Date.now();
  let signed: Uint8Array;
  try {
    signed = await signer(fromB64(order.transaction));
  } catch {
    /* Nothing has been sent at this point, so this one IS a clean no. */
    return { kind: "refused", message: "The wallet did not sign it, so nothing was traded." };
  }

  try {
    const res = await fetch("/api/live/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(req.token) },
      body: JSON.stringify({
        signedTransaction: toB64(signed),
        requestId: order.requestId,
        ticket: order.ticket,
        mint: req.mint,
        side: req.side,
        usd: order.usd,
        said: req.said,
        /* For the execution report only: the quote, the fee rate, the clock. */
        quotedOut: order.outBase,
        feeBps: order.feeBps,
        cipherFee: order.cipherFee,
        startedAt,
      }),
    });
    const r = (await res.json()) as {
      ok?: boolean;
      unknown?: boolean;
      signature?: string | null;
      inAmount?: string | null;
      outAmount?: string | null;
      error?: string | null;
    };
    if (r.ok && r.signature) {
      const outDecimals = order.outDecimals ?? 0;
      return {
        kind: "filled",
        signature: r.signature,
        usd: order.usd ?? 0,
        feeUsd: order.feeUsd ?? 0,
        /* What ARRIVED when the execution reports it; the quote otherwise. */
        outQty: r.outAmount ? Number(r.outAmount) / 10 ** outDecimals : (order.out ?? 0),
        outBase: r.outAmount && /^\d+$/.test(r.outAmount) ? r.outAmount : BigInt(Math.floor((order.out ?? 0) * 10 ** outDecimals)).toString(),
      };
    }
    if (r.unknown) return { kind: "unknown", message: r.error ?? "I can't confirm whether it went through." };
    return {
      kind: "refused",
      message: `It did not go through: ${r.error ?? "the swap failed"}.${r.signature ? ` solscan.io/tx/${r.signature}` : ""} Your coins did not move.`,
    };
  } catch {
    return {
      kind: "unknown",
      message: "I lost the connection while sending it, so I can't say whether it went through. Check your wallet before trying again.",
    };
  }
}
