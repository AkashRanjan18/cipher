import type { WalletBalance } from "./service.ts";
import type { HistoryItem } from "./history.ts";
import type { LiveAccount } from "../live/client.ts";

/**
 * Browser side of the wallet screens. Each call takes the Privy token; the
 * server finds the wallet from it, never from anything sent here.
 */

export type { WalletBalance, HistoryItem };

const authed = (token: string | null): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

/** null = the request failed (shown as failed), never confused with an empty wallet. */
export async function fetchBalance(token: string | null): Promise<WalletBalance | null> {
  if (!token) return null;
  try {
    const res = await fetch("/api/wallet/balance", { headers: authed(token), cache: "no-store" });
    return res.ok ? ((await res.json()) as WalletBalance) : null;
  } catch {
    return null;
  }
}

/** The balance in the shape DepositDialog already reads, so Deposit works for everyone, not only LIVE_USERS. */
export async function fetchBalanceAsLive(token: string | null): Promise<LiveAccount> {
  const b = await fetchBalance(token);
  if (!b) return { live: false };
  return {
    live: false,
    address: b.address,
    sol: b.sol,
    solUsd: b.solPrice,
    tokens: Object.fromEntries(b.tokens.map((t) => [t.mint, { amount: t.amount, decimals: t.decimals }])),
  };
}

export type Built =
  | { ok: true; transaction: string; from: string; to: string; lamports: number; feeLamports: number; leftLamports: number }
  | { ok: false; message: string };

export async function buildWithdraw(token: string | null, to: string, lamports: number): Promise<Built> {
  try {
    const res = await fetch("/api/wallet/withdraw", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authed(token) },
      body: JSON.stringify({ to, lamports }),
    });
    return (await res.json()) as Built;
  } catch {
    return { ok: false, message: "Couldn't reach Cipher. Nothing was sent." };
  }
}

export type Sent =
  | { status: "confirmed"; signature: string }
  | { status: "unknown"; signature: string }
  | { status: "failed"; message: string; signature?: string };

export async function sendWithdraw(token: string | null, signed: string): Promise<Sent> {
  try {
    const res = await fetch("/api/wallet/withdraw/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authed(token) },
      body: JSON.stringify({ signed }),
    });
    return (await res.json()) as Sent;
  } catch {
    /* The request may have reached the server and the transfer gone through. */
    return { status: "failed", message: "Lost contact with Cipher mid-send. Check History before trying again." };
  }
}

export async function fetchHistory(token: string | null, before?: string): Promise<{ items: HistoryItem[]; next: string | null } | null> {
  if (!token) return null;
  try {
    const res = await fetch(`/api/wallet/history${before ? `?before=${before}` : ""}`, { headers: authed(token), cache: "no-store" });
    return res.ok ? ((await res.json()) as { items: HistoryItem[]; next: string | null }) : null;
  } catch {
    return null;
  }
}

export async function deleteAccount(token: string | null): Promise<{ ok: true } | { error: string }> {
  try {
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authed(token) },
      body: JSON.stringify({ confirm: "delete" }),
    });
    return (await res.json()) as { ok: true } | { error: string };
  } catch {
    return { error: "Couldn't reach Cipher. Nothing was deleted." };
  }
}

export async function reportBug(token: string | null, message: string, page: string): Promise<{ ok: true } | { error: string }> {
  try {
    const res = await fetch("/api/support/bug", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authed(token) },
      body: JSON.stringify({ message, page }),
    });
    return (await res.json()) as { ok: true } | { error: string };
  } catch {
    return { error: "Couldn't reach Cipher. Try again." };
  }
}

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
