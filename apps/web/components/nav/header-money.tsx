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
 * Cash and Portfolio on one line, and a Deposit button: the two boxes on the right of the
 * top bar, the SAME on every page (31 Dec 2026, the user: the bar "should
 * remain the same at every click no matter where I click"). They were on the
 * home page only, and the trading page showed a different cash pill.
 *
 * Signed out it renders nothing, so the bar is Log in and nothing else.
 * Figures are the wallet's own (/api/wallet/balance), read every 30 seconds.
 */
/* The last figures read, kept across pages. Every page mounts its own top
   bar, so without this each click began at "…" and widened a beat later
   when the balance arrived, which pushed the search box sideways
   (2 Jan 2027, the user: the bar must not move as they click). */
let last: WalletBalance | null = null;

export function HeaderMoney() {
  const { authenticated, user } = usePrivy();
  const liveToken = useLiveToken();
  const [held, setHeld] = useState<WalletBalance | null>(() => last);
  const [deposit, setDeposit] = useState(false);

  useEffect(() => {
    /* Signed out: forget them, so the next person in this tab never sees them. */
    if (!authenticated) {
      last = null;
      return;
    }
    let alive = true;
    const read = () =>
      void liveToken()
        .then(fetchBalance)
        /* A failed read keeps the last good figures rather than blanking. */
        .then((r) => {
          if (!r) return;
          last = r;
          if (alive) setHeld(r);
        });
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
      {/* One line, one box for the two figures, and a plain Deposit button
          beside it (2 Jan 2027, the user: not the stacked "Deposit more"
          boxes, and the word is just "Deposit"). */}
      <div className="hidden items-center gap-2 lg:flex">
        <div className="flex h-9 items-center divide-x divide-line rounded-xl border border-line font-sans text-[13px]" data-private>
          <span className="flex items-baseline gap-1.5 whitespace-nowrap px-3">
            <span className="text-[12px] text-ash">Cash</span>
            <span className={`min-w-[4.5rem] text-right text-champagne ${NUM}`}>{held ? money(held.solUsd) : "…"}</span>
          </span>
          <span className="flex items-baseline gap-1.5 whitespace-nowrap px-3">
            <span className="text-[12px] text-ash">Portfolio</span>
            <span className={`min-w-[4.5rem] text-right text-champagne ${NUM}`}>{held?.totalUsd != null ? money(held.totalUsd) : "…"}</span>
          </span>
        </div>
        <button
          onClick={() => setDeposit(true)}
          disabled={!address}
          className="h-9 rounded-xl bg-[#f8f9fc] px-4 font-sans text-[13px] font-semibold text-[#121317] hover:bg-white disabled:opacity-40"
        >
          Deposit
        </button>
      </div>
      {deposit && address && <DepositDialog address={address} onClose={() => setDeposit(false)} />}
    </>
  );
}
