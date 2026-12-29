"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_LIMITS, type Check, type Rule, type SortKey } from "@/lib/launches/view";

/**
 * What the trader set on the Launches page, kept in this browser.
 *
 * Watched and hidden coins are kept here too, by mint, so "Hide" survives a
 * reload. Nothing here is money: the one-tap amounts only pre-fill a buy that
 * still goes through the paper account's own checks.
 */
export interface LaunchSettings {
  sizes: number[];
  size: number;
  /** Percent. Passed to the trade as basis points. */
  slip: number;
  lim: Record<Check, number>;
  show: { chk: boolean; flow: boolean };
  rules: Rule[];
  sort: [SortKey, SortKey, SortKey];
  watch: string[];
  hidden: string[];
}

const KEY = "cipher.launches.v1";

export const DEFAULTS: LaunchSettings = {
  sizes: [10, 25, 100],
  size: 25,
  slip: 3,
  lim: DEFAULT_LIMITS,
  show: { chk: true, flow: true },
  rules: [],
  sort: ["new", "prog", "new"],
  watch: [],
  hidden: [],
};

export function useLaunchSettings() {
  const [s, setS] = useState<LaunchSettings>(DEFAULTS);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LaunchSettings>;
      setS({ ...DEFAULTS, ...saved, lim: { ...DEFAULTS.lim, ...saved.lim }, show: { ...DEFAULTS.show, ...saved.show } });
    } catch {
      /* A broken entry is the defaults, not a broken page. */
    }
  }, []);
  const update = useCallback((f: (p: LaunchSettings) => LaunchSettings) => {
    setS((p) => {
      const n = f(p);
      try {
        localStorage.setItem(KEY, JSON.stringify(n));
      } catch {}
      return n;
    });
  }, []);
  return [s, update] as const;
}
