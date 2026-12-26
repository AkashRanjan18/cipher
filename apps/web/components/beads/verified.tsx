"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { poll } from "@/components/trade/poll";
import { displayCap, type TokenInfo } from "@/lib/chain/tokens";
import { cipherVerified, merge } from "@/lib/discover/rank";
import { compactUsd } from "@/lib/format";

/**
 * BEADS' FOURTH COLUMN, the user's call of 26 Dec 2026: Cipher verified.
 *
 * The same rule as Discover's "Cipher verified" list (lib/discover/rank.ts):
 * Jupiter-verified, no more can be minted, no wallet can be frozen, $100K+
 * liquidity, 1,000+ holders, real trading, top 10 under half. Read from the
 * same /api/discover cache, so one fetch serves everyone looking.
 */
export function useVerified() {
  const [s, set] = useState({ tokens: [] as TokenInfo[], loaded: false, failed: false });
  useEffect(() => {
    let alive = true;
    const get = (feed: string) =>
      fetch(`/api/discover?feed=${feed}&limit=100`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { tokens?: TokenInfo[] } | null) => b?.tokens ?? null)
        .catch(() => null);
    const load = async () => {
      const [a, b] = await Promise.all([get("traded"), get("organic")]);
      if (!alive) return;
      /* A failed poll keeps the last good list on screen. */
      if (!a && !b) return set((p) => ({ ...p, loaded: true, failed: p.tokens.length === 0 }));
      set({ tokens: cipherVerified(merge(a ?? [], b ?? [])), loaded: true, failed: false });
    };
    void load();
    const stop = poll(load, 30_000);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return s;
}

export function VerifiedRow({ t }: { t: TokenInfo }) {
  const ch = t.change24h;
  return (
    <li>
      <Link
        href={`/trade?mint=${t.mint}`}
        className="flex items-center gap-3 border-b border-hairline px-3 py-2.5 transition-colors hover:bg-slate/40"
      >
        {t.icon ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.icon} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-[12px] bg-slate object-cover" />
        ) : (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-slate text-[13px] font-bold text-ash">
            {t.symbol.slice(0, 2)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <span className="truncate text-[14px] font-semibold text-champagne">{t.symbol}</span>
            <span className="text-[11px] text-up" title="Cipher verified">
              ✓
            </span>
            <span className="truncate text-[12px] text-ash">{t.name}</span>
          </p>
          <p className="mt-0.5 flex gap-2.5 whitespace-nowrap text-[11.5px] text-ash">
            <span>
              MC <b className="font-semibold text-champagne">{compactUsd(displayCap(t))}</b>
            </span>
            <span>
              L <b className="font-semibold text-champagne">{compactUsd(t.liquidityUsd)}</b>
            </span>
          </p>
        </div>
        <span className={`shrink-0 text-[12.5px] font-semibold tabular-nums ${ch === null ? "text-mute" : ch >= 0 ? "text-up" : "text-down"}`}>
          {ch === null ? "—" : `${ch >= 0 ? "+" : "−"}${Math.abs(ch).toFixed(1)}%`}
        </span>
      </Link>
    </li>
  );
}
