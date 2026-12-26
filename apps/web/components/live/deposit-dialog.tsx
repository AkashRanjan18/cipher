"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import type { LiveAccount } from "@/lib/live/client";
import { fetchBalanceAsLive } from "@/lib/wallet/client";
import { useLiveToken } from "@/lib/auth/use-live-token";

/**
 * Putting money in: the address, a QR code, and the balance moving.
 *
 * THE BALANCE IS THE CONFIRMATION. Someone who has just sent SOL from an
 * exchange wants one thing from this screen: to see it arrive. So it polls
 * while open and says "Received" the moment a balance goes up, rather than
 * leaving them to refresh and guess.
 *
 * Copied here rather than imported from lib/chain/jupiter.ts, which is
 * server code and has no business in the browser bundle.
 */
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const POLL_MS = 5000;

function usdc(a: LiveAccount): number {
  const t = a.tokens?.[USDC_MINT];
  return t ? Number(t.amount) / 10 ** t.decimals : 0;
}

/*
 * The plain address, not a `solana:` link. Exchange apps scan for an address
 * in their withdraw screen and some refuse anything else; wallets accept both.
 * Drawn as rects from the matrix so no generated markup is injected.
 */
function Qr({ text }: { text: string }) {
  const { size, cells } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    const dark: [number, number][] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) dark.push([c, r]);
    return { size: n, cells: dark };
  }, [text]);
  const pad = 4;
  return (
    <svg
      viewBox={`0 0 ${size + pad * 2} ${size + pad * 2}`}
      className="h-48 w-48 rounded-xl"
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code of your wallet address"
    >
      <rect width="100%" height="100%" fill="#fff" />
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x + pad} y={y + pad} width={1} height={1} fill="#000" />
      ))}
    </svg>
  );
}

export function DepositDialog({ address, onClose }: { address: string; onClose: () => void }) {
  const liveToken = useLiveToken();
  const [account, setAccount] = useState<LiveAccount | null>(null);
  const [received, setReceived] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const last = useRef<{ sol: number; usdc: number } | null>(null);

  useEffect(() => {
    let alive = true;
    async function poll() {
      /* The plain balance route, not /api/live/account: Deposit is for everyone now, not only LIVE_USERS. */
      const a = await fetchBalanceAsLive(await liveToken());
      if (!alive) return;
      /* A failed read is shown as failed, never left on "Reading…". */
      if (a.sol == null) return setAccount(a);
      const now = { sol: a.sol, usdc: usdc(a) };
      const before = last.current;
      if (before) {
        /* Dust from rounding is not a deposit; a thousandth of a SOL or a cent is. */
        const parts: string[] = [];
        if (now.sol - before.sol >= 0.001) parts.push(`${(now.sol - before.sol).toFixed(4)} SOL`);
        if (now.usdc - before.usdc >= 0.01) parts.push(`${(now.usdc - before.usdc).toFixed(2)} USDC`);
        if (parts.length) setReceived(`Received ${parts.join(" and ")}`);
      }
      last.current = now;
      setAccount(a);
    }
    void poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [liveToken]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* The address is on screen and selectable either way. */
    }
  }

  const sol = account?.sol ?? null;
  const usd = sol != null && account?.solUsd ? sol * account.solUsd + usdc(account) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Deposit"
        className="w-full max-w-sm rounded-2xl border border-line bg-ink p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-[15px] font-bold text-champagne">Deposit</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-full text-xl text-ash transition-colors hover:bg-slate hover:text-champagne"
          >
            ×
          </button>
        </div>

        <p className="mt-2 font-sans text-[12px] leading-relaxed text-ash">
          Send <span className="font-bold text-champagne">SOL</span> or{" "}
          <span className="font-bold text-champagne">USDC</span> on the{" "}
          <span className="font-bold text-champagne">Solana</span> network only. Coins sent on any other
          network will be lost.
        </p>

        <div className="mt-5 flex justify-center">
          <Qr text={address} />
        </div>

        <div className="mt-5 rounded-lg bg-slate px-3 py-2.5">
          <p className="select-all break-all font-mono text-[11.5px] leading-[1.5] text-champagne">{address}</p>
          <button
            onClick={copy}
            className="mt-2 w-full rounded-md border border-line py-1.5 font-sans text-[10.5px] font-bold uppercase tracking-[0.1em] text-ash transition-colors hover:border-ash hover:text-champagne"
          >
            {copied ? "Copied" : "Copy address"}
          </button>
        </div>

        <div className="mt-5 border-t border-hairline pt-4">
          <div className="flex items-baseline justify-between">
            <span className="font-sans text-[9.5px] font-bold uppercase tracking-[0.11em] text-ash">In your wallet</span>
            <span className="font-sans text-[10px] text-mute">updates every 5s</span>
          </div>
          {account == null ? (
            <p className="mt-1.5 font-mono text-[13px] text-mute">Reading…</p>
          ) : sol == null ? (
            <p className="mt-1.5 font-sans text-[12px] text-down">Couldn&rsquo;t read your wallet. Still trying.</p>
          ) : (
            <div className="mt-1.5 font-mono text-[13px] text-champagne">
              <div>{sol.toFixed(4)} SOL</div>
              {usdc(account) > 0 && <div>{usdc(account).toFixed(2)} USDC</div>}
              {usd != null && <div className="mt-0.5 text-[11px] text-ash">≈ ${usd.toFixed(2)}</div>}
            </div>
          )}
          {received && <p className="mt-2 font-sans text-[12px] font-bold text-up">{received}</p>}
        </div>

        <p className="mt-4 font-sans text-[11px] leading-relaxed text-mute">
          Keep at least 0.01 SOL in the wallet. Every trade pays a small Solana network fee in SOL.
        </p>
      </div>
    </div>
  );
}
