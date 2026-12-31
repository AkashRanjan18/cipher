"use client";

import { useEffect, useRef, useState } from "react";
import { ResetPaperButton } from "./reset-paper";

/**
 * Settings behind the gear, PHONE ONLY: the paper account's Reset, which has
 * no room beside Log in there. The background picker that lived here was
 * removed on 31 Dec 2026 (the user), and with it went the reason for a gear
 * on desktop, where it would have opened an empty menu.
 */
export function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  /* Same closing rules as the account menu beside it. pointerdown, not
     mousedown: iPhone Safari sends no mouse event for a tap on a plain area
     of the page, so a mousedown listener never heard the tap and the menu
     stayed open. Pointer events fire for every touch, on every platform. */
  /* Clear a background saved before the picker was removed. */
  useEffect(() => {
    try {
      window.localStorage.removeItem("cipher:wallpaper");
    } catch {
      /* storage blocked: nothing was saved */
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative shrink-0 sm:hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Settings"
        title="Settings"
        className={`grid h-8 w-8 place-items-center rounded-full border border-line font-mono text-[15px] transition-colors ${
          open ? "text-accent" : "text-ash hover:text-champagne"
        }`}
      >
        ⚙
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Settings"
          className="phone-dropdown absolute right-0 top-full z-40 mt-2 w-[19rem] rounded-xl border border-line bg-ink p-3 shadow-2xl"
        >
          {/* Phone only: the header has no room for Reset beside Log in, and
              there it was one mis-tap from wiping the account. */}
          <div className="flex items-center justify-between">
            <span className="font-sans text-[10px] font-bold uppercase tracking-[0.11em] text-ash">
              Paper account
            </span>
            <ResetPaperButton />
          </div>
        </div>
      )}
    </div>
  );
}
