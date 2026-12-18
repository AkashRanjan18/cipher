"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLiveAccount, type LiveAccount } from "./client.ts";
import { useLiveToken } from "../auth/use-live-token.ts";
import { poll } from "@/components/trade/poll";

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
    void tokenRef.current().then((t) => (t ? fetchLiveAccount(t) : { live: false }))
      /* A failed refresh keeps the last real answer: a blip must not flip a real ticket to paper. */
      .then((next: LiveAccount) => setLive((was) => (next.unknown ? was : next)));
  }, []);
  useEffect(() => {
    refresh();
    const stopPoll = poll(refresh, 20_000);
    return () => stopPoll();
  }, [refresh]);
  return { live, refresh, token };
}
