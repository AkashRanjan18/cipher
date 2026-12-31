"use client";

import type { ReactNode } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { AppHeader } from "@/components/nav/app-header";
import { useLoginModal } from "@/components/auth/login-modal";
import { CoinMark } from "@/components/trade/coin-mark";
import { marketByMint } from "@/lib/chain/markets";
import type { TokenMeta } from "@/components/trade/use-token-meta";

/** History, Portfolio and Settings: the header, a title, and a way in when signed out. */
export function AccountPage({ title, sub, children }: { title: string; sub?: ReactNode; children: (wallet: string | null) => ReactNode }) {
  const { ready, authenticated, user } = usePrivy();
  const { open } = useLoginModal();
  const wallet =
    (user?.linkedAccounts.find((a) => a.type === "wallet" && a.chainType === "solana" && a.walletClientType === "privy") as
      | { address: string }
      | undefined)?.address ?? null;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1920px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-[760px] flex-col gap-4 py-4">
        <div>
          <h1 className="font-sans text-[22px] font-bold text-champagne">{title}</h1>
          {sub && <div className="mt-0.5 font-sans text-[12px] text-ash">{sub}</div>}
        </div>
        {!ready ? (
          <p className="font-sans text-[12px] text-mute">Loading…</p>
        ) : !authenticated ? (
          <div className="rounded-2xl border border-line bg-panel p-6 text-center">
            <p className="font-sans text-[13px] text-ash">Log in to see this.</p>
            <button onClick={open} className="mt-3 rounded-full bg-action px-4 py-2 font-sans text-[12px] font-bold text-white">
              Log in
            </button>
          </div>
        ) : (
          children(wallet)
        )}
      </main>
    </div>
  );
}

/** A coin's mark and name, from listed markets first, then Jupiter's metadata, then the mint itself. */
export function Coin({ mint, meta, size = 28 }: { mint: string; meta?: TokenMeta; size?: number }) {
  const listed = marketByMint(mint);
  const symbol = listed?.symbol ?? meta?.symbol ?? `${mint.slice(0, 4)}…`;
  return <CoinMark symbol={symbol} icon={meta?.icon} hue={listed?.hue} glyph={listed?.glyph} size={size} />;
}

export function coinSymbol(mint: string, meta?: TokenMeta): string {
  return marketByMint(mint)?.symbol ?? meta?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}
