"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useLiveToken } from "@/lib/auth/use-live-token";
import type { Notice } from "@/lib/db/notifications";
import { pushState, turnOff, turnOn, type PushState } from "@/lib/push/client";
import { poll } from "@/components/trade/poll";

/**
 * What happened while the tab was closed: a stop Jupiter fired, a limit
 * that filled, an order that expired. Polled every 30 seconds; opening the
 * list marks it read. A failed load says so, never "nothing new".
 */
export function NotificationBell() {
  const { authenticated } = usePrivy();
  const token = useLiveToken();
  const [data, setData] = useState<{ items: Notice[]; unread: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (open) void pushState().then(setPush).catch(() => setPush("unsupported"));
  }, [open]);

  async function togglePush() {
    const t = await token();
    if (!t || pushBusy) return;
    setPushBusy(true);
    setPushNote(null);
    try {
      const err = push === "on" ? await turnOff(t) : await turnOn(t);
      setPushNote(err);
      setPush(await pushState());
    } catch (e) {
      setPushNote(`That did not work: ${(e as Error).message}`);
    } finally {
      setPushBusy(false);
    }
  }

  const load = useCallback(async () => {
    const t = await token();
    if (!t) return;
    try {
      const res = await fetch("/api/notifications", { headers: { Authorization: `Bearer ${t}` }, cache: "no-store" });
      const j = (await res.json()) as { items?: Notice[]; unread?: number };
      if (!Array.isArray(j.items)) throw new Error();
      setData({ items: j.items, unread: j.unread ?? 0 });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => {
    if (!authenticated) return;
    void load();
    const stopPoll = poll(() => void load(), 30_000);
    return () => stopPoll();
  }, [authenticated, load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && data && data.unread > 0) {
      const t = await token();
      if (t) await fetch("/api/notifications", { method: "POST", headers: { Authorization: `Bearer ${t}` } }).catch(() => {});
      setData({ ...data, unread: 0 });
    }
  }

  if (!authenticated) return null;
  const unread = data?.unread ?? 0;
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => void toggle()}
        aria-label={unread > 0 ? `${unread} new notifications` : "Notifications"}
        className="relative grid h-9 w-9 place-items-center rounded-full border border-line text-ash hover:text-champagne"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-down px-1 text-center font-sans text-[11px] font-semibold text-ink">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="phone-dropdown absolute right-0 top-11 z-50 w-80 rounded-xl border border-line bg-panel p-2 font-sans text-[13px] shadow-xl">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-ash">Notifications</span>
            {(push === "on" || push === "off") && (
              <button onClick={() => void togglePush()} disabled={pushBusy} className="rounded-md border border-line px-2 py-0.5 text-ash hover:text-champagne disabled:opacity-50">
                {pushBusy ? "…" : push === "on" ? "Alerts on this device: on" : "Get alerts on this device"}
              </button>
            )}
          </div>
          {push === "needs-install" && (
            <div className="px-1 pb-1 text-mute">For alerts on iPhone: Share, then Add to Home Screen, and open cipher from there.</div>
          )}
          {push === "blocked" && <div className="px-1 pb-1 text-mute">Notifications are blocked for this site in your browser settings.</div>}
          {pushNote && <div className="px-1 pb-1 text-down">{pushNote}</div>}
          {failed && <div className="px-1 py-2 text-down">Couldn&apos;t load notifications just now.</div>}
          {!failed && data === null && <div className="px-1 py-2 text-mute">Loading…</div>}
          {!failed && data?.items.length === 0 && <div className="px-1 py-2 text-mute">Nothing yet. Fired stops, filled limits and expired orders show up here.</div>}
          <div className="max-h-96 overflow-y-auto">
            {data?.items.map((n) => (
              <div key={n.id} className={`rounded-lg px-2 py-1.5 ${n.read ? "" : "bg-accent/10"}`}>
                <div className="text-champagne">{n.title}</div>
                {n.body && <div className="text-ash">{n.body}</div>}
                <div className="text-mute">{new Date(n.at).toLocaleString()}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
