"use client";

import Link from "next/link";
import { Avatar } from "../avatar";
import type { CoinTrade } from "./use-coin-feed";

/**
 * WHO ON CIPHER IS IN THIS COIN (21 Dec 2026) — the social half of the
 * terminal, the part fomo does well, put where a serious terminal puts its
 * numbers: in a line, above the tape.
 *
 * Every face is a real cipher fill from the coin feed; nothing here is
 * invented, and with no fills it says so instead of filling the space.
 * "Today" is the last 24 hours, counted from the fills' own timestamps.
 */
export function Crowd({ coin, rows }: { coin: string; rows: CoinTrade[] | null }) {
  if (rows === null) return null;

  const traders: string[] = [];
  for (const r of rows) if (!traders.includes(r.handle)) traders.push(r.handle);

  if (traders.length === 0) {
    return (
      <div className="deck-crowd">
        <span className="deck-crowd__empty">No one on Cipher has traded {coin} yet.</span>
      </div>
    );
  }

  const since = Date.now() / 1000 - 86400;
  const today = rows.filter((r) => r.ts >= since);
  const buys = today.filter((r) => r.side === "buy").length;
  const sells = today.length - buys;

  return (
    <div className="deck-crowd">
      <div className="deck-crowd__faces" aria-hidden="true">
        {traders.slice(0, 5).map((h) => (
          <Link key={h} href={`/u/${h}`} tabIndex={-1} title={`@${h}`}>
            <Avatar who={h} size={24} />
          </Link>
        ))}
      </div>
      <div className="min-w-0 leading-tight">
        <div className="deck-crowd__title">
          {traders.length} Cipher trader{traders.length === 1 ? "" : "s"} in {coin}
        </div>
        <div className="deck-crowd__sub">
          {today.length === 0 ? (
            "no trades in the last 24h"
          ) : (
            <>
              <span className="text-(--d-up)">{buys} buy{buys === 1 ? "" : "s"}</span>
              {" · "}
              <span className="text-(--d-down)">{sells} sell{sells === 1 ? "" : "s"}</span>
              {" in 24h"}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
