"use client";

import { useEffect, type ReactNode } from "react";

/**
 * The frame every account window uses: centred on desktop, a sheet from the
 * bottom on a phone, Esc and a click outside close it. bg-ink, not bg-panel:
 * panel goes translucent under a wallpaper (see account-menu.tsx).
 */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-md sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-line bg-ink p-5 shadow-2xl sm:rounded-2xl sm:p-6 ${wide ? "sm:max-w-md" : "sm:max-w-sm"}`}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-[15px] font-bold text-champagne">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-full text-xl text-ash transition-colors hover:bg-slate hover:text-champagne"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const label = "font-sans text-[9.5px] font-bold uppercase tracking-[0.11em] text-ash";
export const primary =
  "w-full rounded-lg bg-action py-2.5 font-sans text-[12px] font-bold text-white transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40";
export const secondary =
  "w-full rounded-lg border border-line py-2.5 font-sans text-[12px] font-bold text-ash transition-colors hover:border-ash hover:text-champagne disabled:opacity-40";
export const field =
  "w-full rounded-lg border border-line bg-slate px-3 py-2.5 font-mono text-[12px] text-champagne outline-none placeholder:text-mute focus:border-ash";
