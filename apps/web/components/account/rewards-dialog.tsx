"use client";

import { useEffect, useState } from "react";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe, type Me } from "@/lib/social/client";
import { money } from "@/lib/format";
import { Modal, label, secondary } from "./modal";

/**
 * REWARDS: your link and what it has earned: 30% of the fees the people you
 * invite pay, one level only (the user's call, 29 Dec 2026).
 *
 * Every number is from referralSummary() (lib/social/profiles.ts). There is
 * no "+$X this week" because nothing records earnings by week yet, and no
 * working Claim because payouts are not built: the button says so instead
 * of pretending.
 */
const RATES = ["30%"];
const WHO = ["People you invited"];

export function RewardsDialog({ onClose }: { onClose: () => void }) {
  const liveToken = useLiveToken();
  const [me, setMe] = useState<Me | null | "failed">(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    void liveToken()
      .then(fetchMe)
      .then((m) => alive && setMe(m ?? "failed"));
    return () => {
      alive = false;
    };
  }, [liveToken]);

  const link = me && me !== "failed" ? `${window.location.origin}/?ref=${me.referral.code}` : null;

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the link is on screen and selectable */
    }
  }

  async function share() {
    if (!link) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Cipher", text: "Trade memecoins by saying it. 10% off fees with my link:", url: link });
        return;
      } catch {
        return; // closed the share sheet
      }
    }
    void copy();
  }

  return (
    <Modal title="Rewards" onClose={onClose} wide>
      {me == null ? (
        <p className="mt-6 font-sans text-[12px] text-mute">Loading…</p>
      ) : me === "failed" ? (
        <p className="mt-6 font-sans text-[12px] text-down">Couldn&rsquo;t load your rewards. Try again in a moment.</p>
      ) : (
        <div className="mt-4 flex flex-col gap-5">
          <div>
            <div className={label}>Earned on real trades</div>
            <div className="mt-1 font-mono text-[28px] font-semibold text-champagne" data-private>
              {money(me.referral.realEarnedUsd)}
            </div>
            {me.referral.earnedUsd > 0 && (
              <div className="font-sans text-[11px] text-ash" data-private>
                + {money(me.referral.earnedUsd)} on paper trades (practice, not paid)
              </div>
            )}
          </div>

          <div>
            <div className={label}>Your link</div>
            <p className="mt-1.5 select-all break-all rounded-lg bg-slate px-3 py-2.5 font-mono text-[12px] text-champagne">{link}</p>
            <div className="mt-2 flex gap-2">
              <button onClick={copy} className={secondary}>
                {copied ? "Copied" : "Copy"}
              </button>
              <button onClick={share} className={secondary}>
                Share
              </button>
            </div>
            <p className="mt-2 font-sans text-[11px] leading-relaxed text-ash">
              People who join with your link pay 10% less in fees. You earn a share of the fees they pay.
            </p>
          </div>

          <div>
            <div className={label}>Your invites</div>
            <div className="mt-1.5 divide-y divide-hairline rounded-lg border border-hairline">
              {me.referral.levels.map((l, i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="font-sans text-[12px] font-bold text-champagne">
                      {RATES[i]} <span className="font-normal text-ash">of fees · {WHO[i]}</span>
                    </div>
                    <div className="font-sans text-[11px] text-mute">
                      {l.people} {l.people === 1 ? "person" : "people"}
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-[12px] text-champagne" data-private>
                    {money(l.realEarnedUsd)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-slate px-3 py-2.5">
            <div>
              <div className={label}>Unclaimed</div>
              <div className="font-mono text-[14px] text-champagne" data-private>
                {money(me.referral.realEarnedUsd)}
              </div>
            </div>
            <button disabled className="rounded-lg border border-line px-3 py-2 font-sans text-[11px] font-bold text-mute">
              Payouts start soon
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
