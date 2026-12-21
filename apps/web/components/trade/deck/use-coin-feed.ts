"use client";

import { useEffect, useState } from "react";
import { useLiveToken } from "@/lib/auth/use-live-token";
import type { PublicTrade } from "@/lib/social/profiles";
import { poll } from "../poll";

export type CoinTrade = PublicTrade & { following: boolean };

/**
 * Every public cipher fill in the open coin (app/api/social/coin). One fetch
 * feeds three places — the Thesis tab, the Following column and the marks on
 * the chart — so they can never disagree about who traded.
 *
 * `null` means the request failed and `[]` means nobody has traded it here:
 * different states, said differently (CLAUDE.md, failed load vs empty).
 */
export function useCoinFeed(mint: string | null): { rows: CoinTrade[] | null; reload: () => void } {
  const liveToken = useLiveToken();
  const [rows, setRows] = useState<CoinTrade[] | null>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!mint) {
      setRows([]);
      return;
    }
    let alive = true;
    const pull = () =>
      void liveToken()
        .then((token) =>
          fetch(`/api/social/coin?mint=${mint}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: "no-store",
          }),
        )
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { trades?: CoinTrade[] } | null) => {
          if (alive) setRows(b?.trades ?? null);
        })
        .catch(() => alive && setRows(null));
    pull();
    const stop = poll(pull, 20_000);
    return () => {
      alive = false;
      stop();
    };
    // liveToken is a fresh function each render; the mint and a reload are
    // what should refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mint, tick]);

  return { rows, reload: () => setTick((n) => n + 1) };
}
