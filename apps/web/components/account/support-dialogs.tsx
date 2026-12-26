"use client";

import { useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { reportBug } from "@/lib/wallet/client";
import { Modal, field, label, primary, secondary } from "./modal";

/**
 * Contact support and Report a bug.
 *
 * The support code is the end of your Privy id: enough for us to find the
 * account, and safe to paste in a public channel, unlike an email or a
 * wallet address. The email shows only when NEXT_PUBLIC_SUPPORT_EMAIL is
 * set; until then the window points at Report a bug, which does reach us.
 */
export function supportCode(userId: string | undefined): string | null {
  if (!userId) return null;
  return userId.replace(/^did:privy:/, "").slice(-8).toUpperCase();
}

const EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? null;

export function SupportDialog({ onClose, onReport }: { onClose: () => void; onReport: () => void }) {
  const { user } = usePrivy();
  const code = supportCode(user?.id);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      /* on screen and selectable */
    }
  };
  return (
    <Modal title="Contact support" onClose={onClose}>
      <div className="mt-4 flex flex-col gap-4">
        {code && (
          <div>
            <div className={label}>Your support code</div>
            <div className="mt-1.5 flex items-center justify-between rounded-lg bg-slate px-3 py-2.5">
              <span className="select-all font-mono text-[15px] tracking-[0.15em] text-champagne">{code}</span>
              <button onClick={() => copy(code)} className="font-sans text-[11px] font-bold text-ash hover:text-champagne">
                {copied === code ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="mt-1.5 font-sans text-[11px] leading-relaxed text-ash">
              Put this in your message so we can find your account. We will never ask for your private key or login code.
            </p>
          </div>
        )}
        {EMAIL ? (
          <div>
            <div className={label}>Email</div>
            <div className="mt-1.5 flex items-center justify-between rounded-lg bg-slate px-3 py-2.5">
              <a href={`mailto:${EMAIL}`} className="font-sans text-[12px] font-bold text-action hover:underline">
                {EMAIL}
              </a>
              <button onClick={() => copy(EMAIL)} className="font-sans text-[11px] font-bold text-ash hover:text-champagne">
                {copied === EMAIL ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        ) : (
          <p className="font-sans text-[12px] leading-relaxed text-ash">
            Write to us through Report a bug. It goes straight to the team with your support code attached.
          </p>
        )}
        <button onClick={onReport} className={secondary}>
          Report a bug
        </button>
      </div>
    </Modal>
  );
}

export function BugDialog({ onClose }: { onClose: () => void }) {
  const liveToken = useLiveToken();
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | { error: string }>("idle");
  async function send() {
    setState("sending");
    const r = await reportBug(await liveToken(), text.trim(), window.location.pathname + window.location.search);
    setState("ok" in r ? "sent" : { error: r.error });
  }
  return (
    <Modal title="Report a bug" onClose={onClose}>
      {state === "sent" ? (
        <div className="mt-6 flex flex-col items-center gap-3 py-4 text-center">
          <p className="font-sans text-[15px] font-bold text-up">Thanks, sent ✓</p>
          <p className="font-sans text-[12px] text-ash">We read every one.</p>
          <button onClick={onClose} className={secondary}>
            Close
          </button>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          <label className="block">
            <span className={label}>What went wrong?</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, 4000))}
              rows={6}
              placeholder="What you did, what you expected, what happened instead."
              className={`${field} mt-1.5 resize-none font-sans`}
            />
          </label>
          <p className="font-sans text-[11px] text-mute">
            The page you&rsquo;re on and your browser are attached. Never paste a private key or login code.
          </p>
          {typeof state === "object" && <p className="font-sans text-[12px] text-down">{state.error}</p>}
          <button onClick={send} disabled={!text.trim() || state === "sending"} className={primary}>
            {state === "sending" ? "Sending…" : "Send"}
          </button>
        </div>
      )}
    </Modal>
  );
}
