"use client";

import { useEffect, useRef, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { PostBox } from "./posts";
import { TRADED_EVENT, type Traded } from "@/lib/social/traded";
import { money } from "@/lib/format";

/**
 * ADD A POST, RIGHT AFTER A TRADE (31 Dec 2026, the user; fomo shows Add
 * thesis on its trade confirmation for a few seconds).
 *
 * Bottom-right, for twelve seconds after a fill: "Bought BONK · $25. Add a
 * post?" Tapping opens the box with the coin already attached, and the timer
 * stops while you write. Mounted once in the root layout, so it follows a
 * trade from the ticket, Sana, Beads or the positions list alike.
 */
const SHOW_MS = 12_000;

export function AfterTrade() {
  const { authenticated } = usePrivy();
  const [t, setT] = useState<Traded | null>(null);
  const [writing, setWriting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Traded>).detail;
      if (!d?.mint) return;
      setT(d);
      setWriting(false);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setT(null), SHOW_MS);
    };
    window.addEventListener(TRADED_EVENT, on);
    return () => {
      window.removeEventListener(TRADED_EVENT, on);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!t || !authenticated) return null;
  const label = t.label || "this coin";
  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    setT(null);
  };

  return (
    <div className="fixed bottom-14 right-4 z-50 w-[min(380px,calc(100vw-2rem))] rounded-2xl border border-line bg-ink p-3 shadow-2xl" role="dialog" aria-label="Add a post">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-sans text-[13.5px] text-champagne">
          {t.side === "buy" ? "Bought" : "Sold"} {label}
          {t.usd > 0 && <span className="text-ash"> · {money(t.usd)}</span>}
        </p>
        {!writing && (
          <button
            onClick={() => {
              if (timer.current) clearTimeout(timer.current);
              setWriting(true);
            }}
            className="rounded-lg bg-[#f8f9fc] px-3 py-1.5 font-sans text-[13px] font-semibold text-[#121317] hover:bg-white"
          >
            Add a post
          </button>
        )}
        <button onClick={close} aria-label="Close" className="px-1 font-sans text-[16px] text-ash hover:text-champagne">
          ×
        </button>
      </div>
      {writing && (
        <div className="mt-2.5">
          <PostBox
            mint={t.mint}
            symbol={t.label || null}
            autoFocus
            placeholder={t.side === "buy" ? `Why did you buy ${label}?` : `Why did you sell ${label}?`}
            onPosted={close}
          />
        </div>
      )}
    </div>
  );
}
