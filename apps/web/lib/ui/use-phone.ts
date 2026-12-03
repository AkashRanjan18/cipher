"use client";

import { useSyncExternalStore } from "react";

/**
 * True under 1024px: phones, and tablets held upright. The same line as
 * Tailwind's `lg`, so a component and the CSS beside it never disagree.
 *
 * The server answers "not a phone", so the first paint is the desktop
 * layout and a phone switches on hydration. That one frame is the price of
 * rendering the chart ONCE: two layouts hidden by CSS would mount two
 * charts and two price sockets on every phone.
 */
const QUERY = "(max-width: 1023px)";

function subscribe(onChange: () => void): () => void {
  const m = window.matchMedia(QUERY);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}

export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}

/** A finger rather than a mouse: no Ctrl key to hold, no hover to rely on. */
export function useTouch(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia("(pointer: coarse)");
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );
}
