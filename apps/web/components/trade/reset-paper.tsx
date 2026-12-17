"use client";

import { useState } from "react";
import { usePaperAccount, OPENING_DEPOSIT } from "@/lib/account/store";
import { useTriggers } from "@/lib/triggers/store";

/**
 * Wipe the paper account: two taps, the second within four seconds.
 *
 * One component so the header (desktop) and the settings menu (phone) cannot
 * drift into two different resets. On a phone it lives behind the gear: in
 * the header it sat beside Log in, one mis-tap from wiping an account.
 */
export function ResetPaperButton({ className = "" }: { className?: string }) {
  const { reset } = usePaperAccount();
  const { clearAll } = useTriggers();
  const [confirming, setConfirming] = useState(false);

  return (
    <button
      onClick={() => {
        if (!confirming) {
          setConfirming(true);
          window.setTimeout(() => setConfirming(false), 4000);
          return;
        }
        reset();
        clearAll();
        setConfirming(false);
      }}
      className={`rounded-lg border px-2 py-1 font-sans text-[9.5px] font-bold uppercase tracking-[0.08em] transition-colors ${
        confirming
          ? "border-down bg-down/15 text-down"
          : "border-line text-ash hover:text-champagne"
      } ${className}`}
    >
      {/* The confirmation names the number it wipes TO, because that is the
          whole question being asked. */}
      {confirming
        ? OPENING_DEPOSIT === 0
          ? "Wipe to $0?"
          : `Wipe to $${(OPENING_DEPOSIT / 1000).toLocaleString("en-US")}k?`
        : "Reset"}
    </button>
  );
}
