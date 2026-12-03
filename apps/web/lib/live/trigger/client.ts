/**
 * The browser's half of a real resting order: sign in to Jupiter once,
 * then for each order sign its deposit. See service.ts for the steps.
 *
 * THE JUPITER SESSION LIVES IN THIS TAB ONLY (sessionStorage). It lets
 * someone list and place orders for this wallet, never move coins on its
 * own: every deposit and every cancel is still signed by the wallet.
 */

import type { Amount, ExitRule, Trigger } from "@cipher/shared";
import { hasSigner, signBase64 } from "../client.ts";

const KEY = "cipher:jup-trigger";

interface Session {
  accessToken: string;
  /** Empty when the SERVER holds the session (it rotates; the tab must not). */
  refreshToken: string;
  /** ms. The access token lasts 15 minutes. */
  expiresAt: number;
  wallet: string;
}

let current: Session | null = null;

function load(wallet: string): Session | null {
  if (current?.wallet === wallet) return current;
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Session | null;
    current = s && s.wallet === wallet ? s : null;
  } catch {
    current = null;
  }
  return current;
}

function save(s: Session | null): void {
  current = s;
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* private mode: the session lives in memory only */
  }
}

async function call(token: string | null, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const res = await fetch("/api/live/trigger", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return { error: "I couldn't reach cipher just now." };
  }
}

function sessionFrom(r: Record<string, unknown>, wallet: string): Session | null {
  if (typeof r.accessToken !== "string") return null;
  const refreshToken = typeof r.refreshToken === "string" ? r.refreshToken : "";
  if (!refreshToken && r.held !== true) return null;
  const t = Date.parse(String(r.expiresAt ?? ""));
  return { accessToken: r.accessToken, refreshToken, expiresAt: Number.isFinite(t) ? t : Date.now() + 14 * 60_000, wallet };
}

/** A usable Jupiter token, signing in with the wallet if there is none. */
async function jwtFor(token: string | null, wallet: string): Promise<string | { error: string }> {
  const s = load(wallet);
  if (s && s.expiresAt - Date.now() > 60_000) return s.accessToken;
  {
    /* Asked even with no session in this tab: the server may hold one from
       another tab or device, which saves the person a signature. */
    const r = await call(token, { op: "refresh", refreshToken: s?.refreshToken || undefined });
    const next = sessionFrom(r, wallet);
    if (next) {
      save(next);
      return next.accessToken;
    }
    save(null);
  }
  if (!hasSigner()) return { error: "Your wallet has not loaded in this tab. Reload the page and try again." };
  const c = await call(token, { op: "challenge" });
  if (typeof c.transaction !== "string") return { error: String(c.error ?? c.refusal ?? "Jupiter did not answer") };
  const signed = await signBase64(c.transaction);
  if (!signed) return { error: "The wallet did not sign in to Jupiter." };
  const v = await call(token, { op: "verify", signedTransaction: signed });
  const next = sessionFrom(v, wallet);
  if (!next) return { error: String(v.error ?? "Jupiter did not accept the signature") };
  save(next);
  return next.accessToken;
}

export interface RestingRequest {
  mint: string;
  label: string;
  entry: { side: "buy" | "sell"; trigger: Trigger; amount: Amount } | null;
  exits: ExitRule[];
  /** The buy these exits ride on: its USD price and base units delivered. */
  fill: { price: number; qty: string } | null;
  said: string;
}

export interface RestingOutcome {
  /** Receipt lines for what is now live with Jupiter. */
  placed: string[];
  /** Placed but unconfirmed: check the order list. */
  unknown: string[];
  /** Why nothing (more) was placed, if anything stopped it. */
  refusal: string | null;
}

/**
 * Place every order a sentence asks for, or none: the plan is refused whole
 * on the server before anything is signed. Once deposits are being signed
 * one by one, a failure part-way is reported exactly as it stands.
 */
export async function placeResting(token: string | null, wallet: string, req: RestingRequest): Promise<RestingOutcome> {
  const out: RestingOutcome = { placed: [], unknown: [], refusal: null };
  const jwt = await jwtFor(token, wallet);
  if (typeof jwt !== "string") return { ...out, refusal: `${jwt.error} Nothing was placed.` };

  /* Coins from a buy a moment ago can take a few seconds to show. */
  let p: Record<string, unknown> = {};
  for (let attempt = 0; attempt < (req.fill ? 4 : 1); attempt++) {
    p = await call(token, { op: "prepare", jwt, mint: req.mint, label: req.label, entry: req.entry, exits: req.exits, fill: req.fill });
    if (!(req.fill && typeof p.refusal === "string" && /hold no/.test(p.refusal))) break;
    await new Promise((r) => setTimeout(r, 2500));
  }
  if (typeof p.refusal === "string") return { ...out, refusal: p.refusal };
  if (!Array.isArray(p.orders)) return { ...out, refusal: `${String(p.error ?? "Jupiter did not answer")}. Nothing was placed.` };

  for (const o of p.orders as { says: string; transaction: string; depositRequestId: string; order: Record<string, unknown> }[]) {
    const signed = await signBase64(o.transaction);
    if (!signed) {
      out.refusal = `The wallet did not sign the ${o.says}, so it was not placed.`;
      break;
    }
    const r = await call(token, {
      op: "create",
      jwt,
      order: o.order,
      depositRequestId: o.depositRequestId,
      depositSignedTx: signed,
      says: o.says,
      said: req.said,
    });
    if (typeof r.id === "string") out.placed.push(o.says);
    else if (typeof r.unknown === "string") out.unknown.push(o.says);
    else {
      out.refusal = `Jupiter did not take the ${o.says}: ${String(r.error ?? "no answer")}.`;
      break;
    }
  }
  return out;
}

/** Null when these exits would place on a buy of `buy`; else why not. */
export async function checkResting(token: string | null, req: { mint: string; label: string; exits: ExitRule[]; buy: Amount }): Promise<string | null> {
  const r = await call(token, { op: "check", ...req });
  if (r.ok === true) return null;
  return String(r.refusal ?? r.error ?? "I couldn't check the stop and target just now.");
}

/**
 * Book whatever Jupiter did since last time (fills, cancels, expiries) and
 * raise a notification for each. `signIn` false never asks the wallet to
 * sign: with no Jupiter session in this tab it simply does nothing, so a
 * background sync can never surprise someone with a signature request.
 */
export async function syncResting(token: string | null, wallet: string, signIn: boolean): Promise<{ booked: number; events: number } | null> {
  if (!signIn) {
    const s = load(wallet);
    if (!s) return null;
  }
  const jwt = await jwtFor(token, wallet);
  if (typeof jwt !== "string") return null;
  const r = await call(token, { op: "sync", jwt });
  return typeof r.booked === "number" && typeof r.events === "number" ? { booked: r.booked, events: r.events } : null;
}

export interface RestingOrder {
  id: string;
  /** Everything Jupiter reports, for the panel to read what it needs. */
  raw: Record<string, unknown>;
}

export async function listResting(token: string | null, wallet: string): Promise<RestingOrder[] | { error: string }> {
  const jwt = await jwtFor(token, wallet);
  if (typeof jwt !== "string") return jwt;
  const r = await call(token, { op: "list", jwt });
  if (!Array.isArray(r.orders)) return { error: String(r.error ?? "Jupiter did not list your orders") };
  return (r.orders as Record<string, unknown>[])
    .filter((o) => typeof o.id === "string")
    .map((o) => ({ id: o.id as string, raw: o }));
}

/** Two signatures' worth: stop the order, then bring the coins back. */
export async function cancelResting(token: string | null, wallet: string, id: string): Promise<string | null> {
  const jwt = await jwtFor(token, wallet);
  if (typeof jwt !== "string") return jwt.error;
  const c = await call(token, { op: "cancel", jwt, id });
  if (typeof c.transaction !== "string" || typeof c.cancelRequestId !== "string") return String(c.error ?? "Jupiter would not cancel it");
  const signed = await signBase64(c.transaction);
  if (!signed) return "The order is stopped, but the wallet did not sign the withdrawal. Cancel it again to get the coins back.";
  const r = await call(token, { op: "confirmCancel", jwt, id, signedTransaction: signed, cancelRequestId: c.cancelRequestId });
  return r.ok ? null : `The order is stopped; the coins are still on their way back (${String(r.error ?? "no answer")}). Cancel it again if they don't arrive.`;
}
