"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * BLUR BALANCES (⌘B / Ctrl+B), like fomo and apes.
 *
 * One attribute on <html>, `data-blur`, and one CSS rule in globals.css that
 * blurs every element marked `data-private`. No component has to re-render
 * or know about it: mark an amount `data-private` and it obeys.
 * Remembered in this browser, so a reload during a screen-share stays hidden.
 */

const KEY = "cipher.blur";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function apply(on: boolean) {
  document.documentElement.toggleAttribute("data-blur", on);
}

export function setBlur(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* private mode: still applies for this page */
  }
  apply(on);
  listeners.forEach((l) => l());
}

export function toggleBlur() {
  setBlur(!document.documentElement.hasAttribute("data-blur"));
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useBlur(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.hasAttribute("data-blur"),
    () => false,
  );
}

/** Mount once per page (the account menu does): restores the setting and listens for ⌘B. */
export function useBlurShortcut() {
  useEffect(() => {
    apply(read());
    listeners.forEach((l) => l());
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "b") return;
      const t = e.target as HTMLElement | null;
      if (t?.isContentEditable) return;
      e.preventDefault();
      toggleBlur();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
