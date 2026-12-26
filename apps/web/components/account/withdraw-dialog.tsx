"use client";

import { useEffect, useState } from "react";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { buildWithdraw, fetchBalance, sendWithdraw, solscanTx, type Sent, type WalletBalance } from "@/lib/wallet/client";
import { isAddress, maxLamports, sol, toLamports, NETWORK_FEE_LAMPORTS } from "@/lib/wallet/transfer";
import { useWalletActions } from "@/components/live/wallet-actions";
import { Modal, field, label, primary, secondary } from "./modal";

/**
 * WITHDRAW: fill in -> review -> done. SOL only for now.
 *
 * The browser never decides whether a withdrawal is allowed. It shows the
 * obvious mistakes as you type (a bad address, more than you have), but the
 * server re-checks everything against the chain twice: when it builds the
 * transfer, and again when it relays the signed one.
 *
 * cipher: SOL only. A USDC or coin withdrawal needs the recipient's token
 * account (an address derived on the ed25519 curve) and is the next step.
 */

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

type Step =
  | { kind: "fill" }
  | { kind: "review"; transaction: string; to: string; lamports: number; feeLamports: number; leftLamports: number }
  | { kind: "sending"; to: string; lamports: number }
  | { kind: "done"; result: Sent; to: string; lamports: number };

export function WithdrawDialog({ address, onClose }: { address: string; onClose: () => void }) {
  const liveToken = useLiveToken();
  const { api, broken, mount } = useWalletActions(address);
  const [balance, setBalance] = useState<WalletBalance | null | "failed">(null);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [step, setStep] = useState<Step>({ kind: "fill" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void liveToken()
      .then(fetchBalance)
      .then((b) => alive && setBalance(b ?? "failed"));
    return () => {
      alive = false;
    };
  }, [liveToken]);

  const have = balance && balance !== "failed" ? Math.round(balance.sol * 1e9) : null;
  const lamports = toLamports(amount);
  const price = balance && balance !== "failed" ? balance.solPrice : null;
  const addressBad = to.trim() !== "" && !isAddress(to.trim());
  const tooMuch = have != null && lamports != null && lamports + NETWORK_FEE_LAMPORTS > have;
  const holdsCoins = balance && balance !== "failed" && balance.tokens.length > 0;

  async function review() {
    if (lamports == null) return;
    setBusy(true);
    setError(null);
    const r = await buildWithdraw(await liveToken(), to.trim(), lamports);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setStep({ kind: "review", ...r });
  }

  async function confirm() {
    if (step.kind !== "review" || !api) return;
    setError(null);
    let signed: Uint8Array;
    try {
      signed = await api.sign(fromB64(step.transaction));
    } catch {
      /* Closed Privy's window, or it failed: either way nothing left the wallet. */
      return setError("The wallet didn't sign, so nothing was sent.");
    }
    setStep({ kind: "sending", to: step.to, lamports: step.lamports });
    const result = await sendWithdraw(await liveToken(), toB64(signed));
    setStep({ kind: "done", result, to: step.to, lamports: step.lamports });
  }

  return (
    <Modal title="Withdraw" onClose={step.kind === "sending" ? () => {} : onClose}>
      {mount}
      {step.kind === "fill" && (
        <div className="mt-4 flex flex-col gap-4">
          <div>
            <div className={label}>Coin</div>
            <div className="mt-1.5 flex items-baseline justify-between rounded-lg bg-slate px-3 py-2.5">
              <span className="font-sans text-[12px] font-bold text-champagne">SOL</span>
              <span className="font-mono text-[11px] text-ash" data-private>
                {balance == null ? "Reading…" : balance === "failed" ? "Couldn't read balance" : `${balance.sol.toFixed(4)} SOL available`}
              </span>
            </div>
            <p className="mt-1 font-sans text-[10.5px] text-mute">SOL only for now. Coins and USDC are coming next.</p>
          </div>

          <label className="block">
            <span className={label}>To address</span>
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="Solana wallet address"
              spellCheck={false}
              autoComplete="off"
              className={`${field} mt-1.5`}
            />
            {addressBad && <span className="mt-1 block font-sans text-[11px] text-down">That isn&rsquo;t a Solana address.</span>}
          </label>

          <label className="block">
            <span className={label}>Amount</span>
            <div className="mt-1.5 flex gap-2">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(",", "."))}
                inputMode="decimal"
                placeholder="0.0"
                className={field}
              />
              <button
                type="button"
                disabled={have == null}
                onClick={() => have != null && setAmount(sol(maxLamports(have)))}
                className="shrink-0 rounded-lg border border-line px-3 font-sans text-[11px] font-bold text-ash hover:border-ash hover:text-champagne disabled:opacity-40"
              >
                Max
              </button>
            </div>
            {amount !== "" && lamports == null && <span className="mt-1 block font-sans text-[11px] text-down">Enter a number, up to 9 decimals.</span>}
            {tooMuch && <span className="mt-1 block font-sans text-[11px] text-down">More than you have, counting the network fee.</span>}
          </label>

          <div className="rounded-lg border border-hairline px-3 py-2.5 font-sans text-[11.5px] text-ash">
            <div className="flex justify-between">
              <span>Network fee</span>
              <span className="font-mono">{sol(NETWORK_FEE_LAMPORTS)} SOL</span>
            </div>
            {lamports != null && price != null && (
              <div className="mt-1 flex justify-between">
                <span>Value</span>
                <span className="font-mono" data-private>≈ ${((lamports / 1e9) * price).toFixed(2)}</span>
              </div>
            )}
            {lamports != null && have != null && !tooMuch && (
              <div className="mt-1 flex justify-between">
                <span>You&rsquo;ll have left</span>
                <span className="font-mono" data-private>{sol(have - lamports - NETWORK_FEE_LAMPORTS)} SOL</span>
              </div>
            )}
          </div>

          {holdsCoins && lamports != null && have != null && have - lamports - NETWORK_FEE_LAMPORTS < 10_000_000 && (
            <p className="font-sans text-[11px] leading-relaxed text-accent">
              You still hold coins. Selling them later needs a little SOL for the network fee, so keep about 0.01 SOL.
            </p>
          )}
          {error && <p className="font-sans text-[12px] text-down">{error}</p>}
          <button
            onClick={review}
            disabled={busy || lamports == null || lamports <= 0 || !isAddress(to.trim()) || tooMuch}
            className={primary}
          >
            {busy ? "Checking…" : "Review"}
          </button>
        </div>
      )}

      {step.kind === "review" && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="rounded-lg bg-slate px-3 py-3">
            <div className={label}>You&rsquo;re sending</div>
            <div className="mt-1 font-mono text-[20px] font-semibold text-champagne">{sol(step.lamports)} SOL</div>
            {price != null && <div className="font-mono text-[11px] text-ash">≈ ${((step.lamports / 1e9) * price).toFixed(2)}</div>}
            <div className={`${label} mt-3`}>To</div>
            {/* The WHOLE address: this is the last moment a wrong one can be caught. */}
            <p className="mt-1 select-all break-all font-mono text-[12px] leading-[1.5] text-champagne">{step.to}</p>
            <div className="mt-3 flex justify-between font-sans text-[11px] text-ash">
              <span>Network fee</span>
              <span className="font-mono">{sol(step.feeLamports)} SOL</span>
            </div>
            <div className="mt-1 flex justify-between font-sans text-[11px] text-ash">
              <span>Left in your wallet</span>
              <span className="font-mono">{sol(step.leftLamports)} SOL</span>
            </div>
          </div>
          <p className="font-sans text-[12px] font-bold text-champagne">This can&rsquo;t be undone. Check the address.</p>
          {broken && <p className="font-sans text-[12px] text-down">Your wallet couldn&rsquo;t load. Reload the page and try again.</p>}
          {error && <p className="font-sans text-[12px] text-down">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => setStep({ kind: "fill" })} className={secondary}>
              Back
            </button>
            <button onClick={confirm} disabled={!api} className={primary}>
              {api ? "Confirm and send" : "Loading wallet…"}
            </button>
          </div>
        </div>
      )}

      {step.kind === "sending" && (
        <div className="mt-6 flex flex-col items-center gap-2 py-6 text-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-champagne" />
          <p className="font-sans text-[13px] font-bold text-champagne">Sending {sol(step.lamports)} SOL…</p>
          <p className="font-sans text-[11px] text-ash">Waiting for Solana to confirm. Keep this open.</p>
        </div>
      )}

      {step.kind === "done" && (
        <div className="mt-6 flex flex-col items-center gap-2 py-4 text-center">
          {step.result.status === "confirmed" ? (
            <>
              <p className="font-sans text-[16px] font-bold text-up">Sent ✓</p>
              <p className="font-sans text-[12px] text-ash">
                {sol(step.lamports)} SOL to {step.to.slice(0, 4)}…{step.to.slice(-4)}
              </p>
            </>
          ) : step.result.status === "unknown" ? (
            <>
              <p className="font-sans text-[15px] font-bold text-champagne">Sent, not confirmed yet</p>
              <p className="font-sans text-[12px] leading-relaxed text-ash">
                Solana hasn&rsquo;t confirmed it in 40 seconds. Check it on Solscan before sending again, or you may send twice.
              </p>
            </>
          ) : (
            <>
              <p className="font-sans text-[15px] font-bold text-down">Not sent</p>
              <p className="font-sans text-[12px] leading-relaxed text-ash">{step.result.message}</p>
            </>
          )}
          {"signature" in step.result && step.result.signature && (
            <a href={solscanTx(step.result.signature)} target="_blank" rel="noreferrer" className="font-sans text-[12px] font-bold text-action hover:underline">
              View on Solscan ↗
            </a>
          )}
          <button onClick={onClose} className={`${secondary} mt-3`}>
            Close
          </button>
        </div>
      )}
    </Modal>
  );
}
