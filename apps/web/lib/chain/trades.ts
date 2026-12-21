import { fresh } from "../cache/fresh.ts";

/**
 * THE LAST TRADES IN A COIN, for the terminal's Trades column (21 Dec 2026,
 * the user's design). Every row is a real swap with its transaction, so the
 * column can link each one to Solscan.
 *
 * Source: GeckoTerminal, the same free, keyless vendor as wallets.ts. One
 * pool, the busiest by 24h volume — the tape of the place the coin actually
 * trades. Summing pools would interleave venues; one honest tape beats a
 * merged one nobody can check.
 *
 * cipher: one pool, polled. The upgrade is a Helius websocket on every pool
 * the router uses, which is when this becomes a real-time tape.
 */

export interface Trade {
  /** Unix ms. */
  ts: number;
  /** Bought or sold THIS coin — not the pool's base token. */
  side: "buy" | "sell";
  usd: number;
  wallet: string;
  tx: string;
}

const GT = "https://api.geckoterminal.com/api/v2/networks/solana";

interface GtTrade {
  attributes?: {
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    to_token_address?: string;
    volume_in_usd?: string;
    is_anomalous?: boolean;
  };
}

/* The busiest pool barely changes minute to minute, and the free tier is 30
   calls a minute shared with wallets.ts: ten minutes. */
function busiestPool(mint: string): Promise<string | null> {
  return fresh(`pool:${mint}`, 600_000, async () => {
    const res = await fetch(`${GT}/tokens/${mint}/pools?page=1`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      data?: { attributes?: { address?: string; volume_usd?: { h24?: string } } }[];
    };
    const pools = Array.isArray(body.data) ? body.data : [];
    let best: string | null = null;
    let most = -1;
    for (const p of pools) {
      const v = Number(p.attributes?.volume_usd?.h24 ?? 0);
      if (p.attributes?.address && v > most) {
        most = v;
        best = p.attributes.address;
      }
    }
    return best;
  });
}

/** Parsing split out so the side rule is testable without the network. */
export function toTrades(mint: string, rows: GtTrade[], limit = 40): Trade[] {
  const out: Trade[] = [];
  for (const r of rows) {
    const a = r.attributes;
    if (!a || a.is_anomalous) continue;
    const ts = Date.parse(a.block_timestamp ?? "");
    const usd = Number(a.volume_in_usd);
    if (!Number.isFinite(ts) || !Number.isFinite(usd) || !a.tx_hash || !a.tx_from_address) continue;
    /* GeckoTerminal's `kind` is relative to the pool's base token, so on a
       pool where this coin is the quote it says "buy" for a sale. What the
       wallet RECEIVED cannot be read backwards. */
    out.push({
      ts,
      side: a.to_token_address === mint ? "buy" : "sell",
      usd,
      wallet: a.tx_from_address,
      tx: a.tx_hash,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Null when the vendor failed, [] when the coin has no pool or no trades:
 * the column says which, rather than showing a failure as a quiet market.
 */
export function recentTrades(mint: string): Promise<Trade[] | null> {
  return fresh(`trades:${mint}`, 8_000, async () => {
    try {
      const pool = await busiestPool(mint);
      if (!pool) return [];
      const res = await fetch(`${GT}/pools/${pool}/trades`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { data?: GtTrade[] };
      return toTrades(mint, Array.isArray(body.data) ? body.data : []);
    } catch {
      return null;
    }
  });
}
