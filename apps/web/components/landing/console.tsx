"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EXAMPLES } from "@/lib/landing/examples";

/**
 * The hero's right half: Sana, typing a sentence and showing the orders it
 * becomes. This is the one thing no other trading homepage can show, so it
 * is the first thing on this one.
 *
 * Every sentence and every order line comes from lib/landing/examples.ts,
 * whose test runs each one through the real compiler. The page cannot show
 * an answer the product would not give.
 *
 * It plays on its own, one example after another. Clicking a chip jumps to
 * that example and stops the autoplay, because someone who chose one wants
 * to read it, not have it taken away.
 */
const TYPE_MS = 26;
const ORDER_MS = 220;
const HOLD_MS = 3600;

const TONE: Record<string, string> = {
  BUY: "text-(--up)",
  SELL: "text-(--down)",
  STOP: "text-(--down)",
  THEN: "text-(--up)",
  WHEN: "text-(--blue)",
  AFTER: "text-(--n-mute)",
};

export function Console() {
  const [i, setI] = useState(0);
  const [typed, setTyped] = useState(0);
  const [shown, setShown] = useState(0);
  const [auto, setAuto] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ex = EXAMPLES[i];

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setTyped(ex.say.length);
      setShown(ex.orders.length);
      return;
    }
    const clear = () => {
      if (timer.current) clearTimeout(timer.current);
    };
    if (typed < ex.say.length) timer.current = setTimeout(() => setTyped((n) => n + 1), TYPE_MS);
    else if (shown < ex.orders.length) timer.current = setTimeout(() => setShown((n) => n + 1), ORDER_MS + (shown === 0 ? 260 : 0));
    else if (auto)
      timer.current = setTimeout(() => {
        setI((n) => (n + 1) % EXAMPLES.length);
        setTyped(0);
        setShown(0);
      }, HOLD_MS);
    return clear;
  }, [typed, shown, auto, ex]);

  const pick = (n: number) => {
    setAuto(false);
    setI(n);
    setTyped(0);
    setShown(0);
  };

  const done = typed >= ex.say.length && shown >= ex.orders.length;

  return (
    <div className="relative rounded-2xl border border-(--n-line) bg-(--n-900)/85 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)] backdrop-blur">
      <div className="flex items-center justify-between border-b border-(--n-line) px-5 py-3">
        <p className="text-[13px] font-semibold text-(--n-text)">Sana</p>
        <p className="mono flex items-center gap-2 text-[11px] text-(--n-mute)">
          <span className={`h-1.5 w-1.5 rounded-full ${done ? "bg-(--up)" : "bg-(--blue)"}`} />
          {done ? `${ex.orders.length} lines` : "reading"}
        </p>
      </div>

      <div className="px-5 pb-5 pt-5">
        <div className="mono min-h-[56px] rounded-xl border border-(--n-line) bg-(--n-950) px-4 py-3.5 text-[14.5px] leading-relaxed text-(--n-text)">
          <span className="text-(--n-mute)">&gt; </span>
          {ex.say.slice(0, typed)}
          <span className="home-caret" />
        </div>

        <div className="mt-4 min-h-[188px]">
          {ex.orders.slice(0, shown).map((o, k) => (
            <div key={`${i}-${k}`} className="home-order-in flex items-baseline gap-4 border-b border-(--n-line) py-3 last:border-b-0">
              <span className={`mono w-14 shrink-0 text-[11.5px] font-semibold tracking-wider ${TONE[o.label] ?? "text-(--n-text)"}`}>
                {o.label}
              </span>
              <span className="text-[14.5px] text-(--n-text)">{o.value}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-(--n-line) px-4 py-3">
        {EXAMPLES.map((e, n) => (
          <button
            key={e.name}
            onClick={() => pick(n)}
            className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${
              n === i ? "bg-white/10 text-(--n-text)" : "text-(--n-mute) hover:text-(--n-text)"
            }`}
          >
            {e.name}
          </button>
        ))}
        <Link href="/trade" className="ml-auto self-center px-1 text-[12px] font-medium text-(--blue) hover:underline">
          Type your own →
        </Link>
      </div>
    </div>
  );
}
