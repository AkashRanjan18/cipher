"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveAccount, type LiveAccount } from "./client.ts";
import { useLiveToken } from "../auth/use-live-token.ts";

/**
 * Is this person trading real money, and what does the wallet hold. Asked
 * of the server (which reads the chain), every 20 seconds and after each
 * trade. `{ live: false }` until it answers, so nothing real is offered on a
 * guess.
 */
export function useLiveAccount(): { live: LiveAccount; refresh: () => void; token: () => Promise<string | null> } {
  const token = useLiveToken();
  const [live, setLive] = useState<LiveAccount>({ live: false });
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const refresh = useCallback(() => {
    void tokenRef.current().then((t) => (t ? fetchLiveAccount(t) : { live: false })).then(setLive);
  }, []);
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 20_000);
    return () => clearInterval(id);
  }, [refresh]);
  return { live, refresh, token };
}
