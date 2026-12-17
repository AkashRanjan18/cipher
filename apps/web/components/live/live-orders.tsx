"use client";

import { useCallback, useEffect, useState } from "react";
import { listResting, cancelResting, syncResting, type RestingOrder } from "@/lib/live/trigger/client";
import { usd } from "@/lib/format";
import { poll } from "@/components/trade/poll";

/**
 * The real resting orders Jupiter holds for this wallet, with Cancel.
 *
 * Read from Jupiter every time, never from cipher's own trail: what Jupiter
 * holds is what will fire. Listing needs a Jupiter sign-in, which is a
 * wallet signature, so the list loads on a tap rather than on every page
 * view. A failed load says so; it never shows as "no orders".
 */
export function LiveOrders({ wallet, token, label }: { wallet: string; token: () => Promise<string | null>; label: (mint: string) => string }) {
  const [orders, setOrders] = useState<RestingOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);

  const load = useCallback(async () => {
    /* Book anything Jupiter did first, so the list and the positions agree. */
    await syncResting(await token(), wallet, true);
    const r = await listResting(await token(), wallet);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    setError(null);
    setOrders(r);
  }, [token, wallet]);

  useEffect(() => {
    if (!opened) return;
    void load();
    const stopPoll = poll(() => void load(), 30_000);
    return () => stopPoll();
  }, [opened, load]);

  async function cancel(id: string) {
    setBusy(id);
    const why = await cancelResting(await token(), wallet, id);
    setBusy(null);
    if (why) setError(why);
    await load();
  }

  if (!opened) {
    return (
      <button onClick={() => setOpened(true)} className="rounded-xl border border-line px-3 py-2 text-left text-[13px] text-ash hover:text-champagne">
        Show my real stop, target and limit orders
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line p-2 text-[13px]">
      <div className="flex items-center justify-between text-ash">
        <span>Real orders held by Jupiter</span>
        <button onClick={() => void load()} className="text-action hover:underline">Refresh</button>
      </div>
      {error && <div className="text-down">{error}</div>}
      {orders === null && !error && <div className="text-mute">Loading…</div>}
      {orders !== null && orders.length === 0 && <div className="text-mute">None waiting.</div>}
      {orders?.map((o) => (
        <div key={o.id} className="flex items-center justify-between gap-2">
          <span className="text-champagne">{describe(o.raw, label)}</span>
          <button
            disabled={busy !== null}
            onClick={() => void cancel(o.id)}
            className="shrink-0 rounded-md border border-line px-2 py-0.5 text-ash hover:text-down disabled:opacity-50"
          >
            {busy === o.id ? "Cancelling…" : "Cancel"}
          </button>
        </div>
      ))}
    </div>
  );
}

const SOL = "So11111111111111111111111111111111111111112";
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN);

/** Jupiter's own fields, read defensively: the API is in beta. */
function describe(o: Record<string, unknown>, label: (mint: string) => string): string {
  const input = String(o.inputMint ?? "");
  const output = String(o.outputMint ?? "");
  const coin = label(input === SOL ? output : input);
  const buy = input === SOL;
  const tp = num(o.tpPriceUsd);
  const sl = num(o.slPriceUsd);
  const at = num(o.triggerPriceUsd);
  const trail = num(o.trailingBps);
  const state = typeof o.state === "string" ? o.state : typeof o.status === "string" ? o.status : "";
  let what: string;
  if (Number.isFinite(tp) && Number.isFinite(sl)) what = `${buy && Number.isFinite(at) ? `buy ${coin} at ${usd(at)}, then ` : `${coin}: `}sell at ${usd(tp)} or stop at ${usd(sl)}`;
  else if (Number.isFinite(trail)) what = `${coin}: trailing stop ${trail / 100}%`;
  else if (Number.isFinite(at)) what = `${buy ? "buy" : o.triggerCondition === "above" ? "target" : "stop"} ${coin} at ${usd(at)}`;
  else what = `${coin} order`;
  return state && state !== "open" ? `${what} (${state})` : what;
}
