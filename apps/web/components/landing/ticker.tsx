"use client";

import { useEffect, useState } from "react";
import { MAJOR_MINTS } from "@/lib/discover/majors";
import { price, pct } from "@/lib/format";
import { Spark, useSparks } from "@/components/discover/spark";

/**
 * The price row under the hero: real prices for the majors
 * and blue chips, from the same /api/beads route Discover's Major list uses,
 * refreshed every 20 seconds.
 *
 * A trader's first question on any trading site is "is this thing live?".
 * A moving tape of correct prices answers it before a word is read.
 *
 * Until the first answer arrives it renders an empty bar of the same height,
 * never placeholder prices: a made-up number on a trading page is a lie.
 */
type Coin = { mint: string; symbol: string; icon: string | null; price: number; change: number | null };

export function Ticker() {
  const [coins, setCoins] = useState<Coin[]>([]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`/api/beads?mints=${MAJOR_MINTS.slice(0, 40).join(",")}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!alive || !j?.tokens) return;
          const list = (j.tokens as Record<string, any>[])
            .filter((t) => t.priceUsd > 0)
            .sort((a, b) => (b.mcap ?? 0) - (a.mcap ?? 0))
            .map((t) => ({
              mint: t.mint,
              symbol: t.symbol,
              icon: t.icon ?? null,
              price: t.priceUsd,
              change: t.windows?.["24h"]?.priceChangePct ?? null,
            }));
          if (list.length) setCoins(list);
        })
        .catch(() => {});
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  /* The day's price line beside each coin (2 Jan 2027, the user: "that up
     and down thing"), from the same route as Discover's row charts. */
  const spark = useSparks(coins.map((c) => c.mint), "24h");

  return (
    <div className="home-tape-wrap relative h-[76px] overflow-hidden">
      {coins.length > 0 && (
        <div className="home-tape h-full items-center">
          {[0, 1].map((copy) => (
            <div key={copy} className="flex items-center" aria-hidden={copy === 1}>
              {coins.map((c) => (
                <a
                  key={c.mint}
                  href={`/trade?mint=${c.mint}`}
                  className="flex items-center gap-3 px-6 transition-opacity hover:opacity-70"
                >
                  {c.icon ? (
                    <img src={c.icon} alt="" width={30} height={30} className="h-[30px] w-[30px] rounded-full" />
                  ) : (
                    <span className="h-[30px] w-[30px] rounded-full bg-(--line)" />
                  )}
                  <span className="leading-tight">
                    <span className="block text-[15px] font-medium text-white">{c.symbol}</span>
                    <span className="mono block text-[12.5px] text-(--soft)">
                      ${price(c.price)}
                      {c.change != null && (
                        <span className={`ml-2 ${c.change >= 0 ? "text-(--up)" : "text-(--down)"}`}>{pct(c.change)}</span>
                      )}
                    </span>
                  </span>
                  <Spark data={spark(c.mint)} up={c.change} width={64} height={26} />
                </a>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-(--ground) to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-(--ground) to-transparent" />
    </div>
  );
}
