"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * WHAT'S NEW (29 Dec 2026, the user's ask): the features shipped to
 * cipherlabs.trade, newest first, on the home page people land on after login.
 *
 * Only what is live goes here. A line describing something that is not on
 * the site is the same kind of untruth as an invented leaderboard, so a new
 * entry is added in the same commit that ships the feature.
 */
type Update = { date: string; title: string; text: string; href?: string };

const UPDATES: Update[] = [
  {
    date: "29 Dec",
    title: "Launches",
    text: "Every new Solana coin in three lanes: Just launched, Bonding and Graduation. Hundreds of coins, live, with one-tap paper buys and your own filters.",
    href: "/launches",
  },
  {
    date: "29 Dec",
    title: "This home page",
    text: "Your wallet, Sana, the day's movers, top leaders and who is trading now, in one place after you log in.",
  },
  {
    date: "27 Dec",
    title: "Account menu",
    text: "Withdraw, history, portfolio and settings, one tap from your avatar. New profiles for you and every leader.",
    href: "/portfolio",
  },
  {
    date: "23 Dec",
    title: "New chart",
    text: "22 timeframes and a full indicator catalogue on the trading page, with a new coin bar on top.",
    href: "/trade",
  },
  {
    date: "21 Dec",
    title: "New trading screen",
    text: "Coin card, live trades, holders, positions, orders and history, and a ticket with Stop and Ladder built in.",
    href: "/trade",
  },
  {
    date: "20 Dec",
    title: "Referrals",
    text: "Earn 30% of the fees your friends pay. Friends get 10% off.",
  },
  {
    date: "19 Dec",
    title: "Beads and Discover",
    text: "Coins nearing graduation and just graduated, with Axiom's safety defaults, and a page to find coins.",
    href: "/beads",
  },
  {
    date: "19 Dec",
    title: "Sana reads every word",
    text: "Sana accounts for every word of your sentence before she trades, and asks when anything is unclear.",
  },
  {
    date: "17 Dec",
    title: "Safety check on every buy",
    text: "Before a real buy, Cipher checks the coin can't be frozen or minted at will by its creator.",
  },
  {
    date: "3 Dec",
    title: "Real stops, targets and limits",
    text: "Real Buy and Sell, stop losses, targets and limit orders, which fire even with the tab closed, and a bell that tells you.",
    href: "/trade",
  },
  {
    date: "3 Dec",
    title: "Cipher on your phone",
    text: "One panel at a time, a tab bar, and Sana always in reach. Add it to your Home Screen.",
  },
  {
    date: "2 Dec",
    title: "Deposit",
    text: "Your address and a QR code, with a balance that shows the money arriving.",
  },
];

const FIRST = 5;

export function WhatsNew() {
  const [all, setAll] = useState(false);
  const list = all ? UPDATES : UPDATES.slice(0, FIRST);
  return (
    <section className="rounded-2xl border border-line bg-panel">
      <div className="px-4 pb-1 pt-3.5">
        <h2 className="font-sans text-[14px] font-bold text-champagne">What&apos;s new</h2>
      </div>
      <ul className="px-4 pb-2">
        {list.map((u) => (
          <li key={u.date + u.title} className="border-b border-line/60 py-2.5 last:border-b-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-sans text-[13px] font-semibold text-champagne">{u.title}</span>
              <span className="shrink-0 font-sans text-[11px] text-mute">{u.date}</span>
            </div>
            <p className="mt-0.5 font-sans text-[12px] leading-snug text-ash">{u.text}</p>
            {u.href && (
              <Link href={u.href} className="mt-1 inline-block font-sans text-[12px] font-semibold text-action hover:brightness-125">
                Open →
              </Link>
            )}
          </li>
        ))}
      </ul>
      {UPDATES.length > FIRST && (
        <button
          onClick={() => setAll((v) => !v)}
          className="w-full border-t border-line py-2.5 font-sans text-[12px] font-semibold text-ash hover:text-champagne"
        >
          {all ? "Show less" : `Show all ${UPDATES.length}`}
        </button>
      )}
    </section>
  );
}
