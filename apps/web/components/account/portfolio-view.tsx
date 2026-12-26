"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchBalance, type WalletBalance } from "@/lib/wallet/client";
import { money } from "@/lib/format";
import { useTokenMeta } from "@/components/trade/use-token-meta";
import { DepositDialog } from "@/components/live/deposit-dialog";
import { AccountPage, Coin, coinSymbol } from "./page-shell";
import { WithdrawDialog } from "./withdraw-dialog";

/**
 * /portfolio: what the wallet holds right now, valued at Jupiter's price.
 *
 * Value only, no profit column: profit needs a cost, and a coin that arrived
 * by transfer has none (CLAUDE.md, "tokens received by transfer"). Profit on
 * cipher's own trades is on your profile, where the fills are.
 */
export function PortfolioView() {
  return <AccountPage title="Portfolio">{(wallet) => <Holdings wallet={wallet} />}</AccountPage>;
}

function Holdings({ wallet }: { wallet: string | null }) {
  const liveToken = useLiveToken();
  const [b, setB] = useState<WalletBalance | null | "failed">(null);
  const [dialog, setDialog] = useState<"deposit" | "withdraw" | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () =>
      void liveToken()
        .then(fetchBalance)
        .then((r) => alive && setB(r ?? "failed"));
    read();
    const id = window.setInterval(read, 30_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [liveToken]);

  const mints = useMemo(() => (b && b !== "failed" ? b.tokens.map((t) => t.mint) : []), [b]);
  const meta = useTokenMeta(mints);

  if (!wallet) return <p className="font-sans text-[12px] text-mute">No wallet on this account yet.</p>;

  return (
    <>
      <div className="rounded-2xl border border-line bg-panel p-5">
        <div className="font-sans text-[9.5px] font-bold uppercase tracking-[0.11em] text-ash">Total value</div>
        <div className="mt-1 font-mono text-[32px] font-semibold text-champagne" data-private>
          {b == null ? "…" : b === "failed" || b.totalUsd == null ? "—" : money(b.totalUsd)}
        </div>
        {b === "failed" && <p className="font-sans text-[12px] text-down">Couldn&rsquo;t read your wallet. Retrying every 30s.</p>}
        <div className="mt-4 grid max-w-xs grid-cols-2 gap-2">
          <button onClick={() => setDialog("deposit")} className="rounded-lg bg-accent py-2 font-sans text-[12px] font-bold text-ink hover:brightness-110">
            Deposit
          </button>
          <button onClick={() => setDialog("withdraw")} className="rounded-lg border border-line py-2 font-sans text-[12px] font-bold text-champagne hover:border-ash">
            Withdraw
          </button>
        </div>
      </div>

      {b && b !== "failed" && (
        <div className="rounded-2xl border border-line bg-panel">
          <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-hairline px-3 py-2 font-sans text-[10px] font-bold uppercase tracking-[0.1em] text-mute sm:grid-cols-[1fr_8rem_8rem]">
            <span>Coin</span>
            <span className="text-right">Amount</span>
            <span className="text-right">Value</span>
          </div>
          <ul className="divide-y divide-hairline">
            <li className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-3 py-2.5 sm:grid-cols-[1fr_8rem_8rem]">
              <div className="flex items-center gap-2.5">
                <Coin mint="So11111111111111111111111111111111111111112" size={28} />
                <span className="font-sans text-[13px] font-bold text-champagne">SOL</span>
              </div>
              <span className="text-right font-mono text-[12px] text-ash" data-private>
                {b.sol.toFixed(4)}
              </span>
              <span className="text-right font-mono text-[12px] text-champagne" data-private>
                {b.solUsd == null ? "—" : money(b.solUsd)}
              </span>
            </li>
            {b.tokens.map((t) => (
              <li key={t.mint}>
                <Link
                  href={`/trade?mint=${t.mint}`}
                  className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-3 py-2.5 transition-colors hover:bg-slate sm:grid-cols-[1fr_8rem_8rem]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Coin mint={t.mint} meta={meta[t.mint]} size={28} />
                    <span className="truncate font-sans text-[13px] font-bold text-champagne">{coinSymbol(t.mint, meta[t.mint])}</span>
                  </div>
                  <span className="text-right font-mono text-[12px] text-ash" data-private>
                    {(Number(t.amount) / 10 ** t.decimals).toLocaleString(undefined, { maximumSignificantDigits: 6 })}
                  </span>
                  <span className="text-right font-mono text-[12px] text-champagne" data-private>
                    {t.usd == null ? "No price" : money(t.usd)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {b.tokens.length === 0 && (
            <p className="border-t border-hairline px-3 py-4 font-sans text-[12px] text-ash">No coins yet, only SOL. Buy one from the terminal.</p>
          )}
        </div>
      )}
      <p className="font-sans text-[11px] text-mute">Profit on your Cipher trades is on your profile, under Trades.</p>

      {dialog === "deposit" && <DepositDialog address={wallet} onClose={() => setDialog(null)} />}
      {dialog === "withdraw" && <WithdrawDialog address={wallet} onClose={() => setDialog(null)} />}
    </>
  );
}
