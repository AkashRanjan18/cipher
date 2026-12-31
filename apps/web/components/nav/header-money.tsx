"use client";

import { useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { DepositDialog } from "@/components/live/deposit-dialog";
import { NUM } from "@/components/people/bits";
import { poll } from "@/components/trade/poll";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchBalance, type WalletBalance } from "@/lib/wallet/client";
import { money } from "@/lib/format";

/**
 * Cash with "Deposit more", and Portfolio: the two boxes on the right of the
 * top bar, the SAME on every page (31 Dec 2026, the user: the bar "should
 * remain the same at every click no matter where I click"). They were on the
 * home page only, and the trading page showed a different cash pill.
 *
 * Signed out it renders nothing, so the bar is Log in and nothing else.
 * Figures are the wallet's own (/api/wallet/balance), read every 30 seconds.
 */
export function HeaderMoney() {
  const { authenticated, user } = usePrivy();
  const liveToken = useLiveToken();
  const [held, setHeld] = useState<WalletBalance | null>(null);
  const [deposit, setDeposit] = useState(false);

  useEffect(() => {
    if (!authenticated) return;
    let alive = true;
    const read = () =>
      void liveToken()
        .then(fetchBalance)
        /* A failed read keeps the last good figures rather than blanking. */
        .then((r) => alive && r && setHeld(r));
    read();
    const stop = poll(read, 30_000);
    return () => {
      alive = false;
      stop();
    };
  }, [authenticated, liveToken]);

  if (!authenticated) return null;
  const address =
    (user?.linkedAccounts.find((a) => a.type === "wallet" && a.chainType === "solana" && a.walletClientType === "privy") as
      | { address: string }
      | undefined)?.address ?? null;

  return (
    <>
      <div className="hidden items-center gap-2 lg:flex">
        <div className="rounded-xl border border-line px-3 py-1.5 leading-tight">
          <div className={`whitespace-nowrap text-[13px] text-champagne ${NUM}`} data-private>
            {held ? money(held.solUsd) : "…"} <span className="font-sans text-[12px] font-normal text-ash">cash</span>
          </div>
          <button onClick={() => setDeposit(true)} disabled={!address} className="font-sans text-[12px] font-semibold text-action hover:brightness-125 disabled:opacity-40">
            Deposit more
          </button>
        </div>
        <div className="rounded-xl border border-line px-3 py-1.5 leading-tight">
          <div className={`whitespace-nowrap text-[13px] text-champagne ${NUM}`} data-private>
            {held?.totalUsd != null ? money(held.totalUsd) : "…"}
          </div>
          <div className="font-sans text-[12px] text-ash">Portfolio</div>
        </div>
      </div>
      {deposit && address && <DepositDialog address={address} onClose={() => setDeposit(false)} />}
    </>
  );
}
