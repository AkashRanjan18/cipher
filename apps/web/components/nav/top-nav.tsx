"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { useLoginModal } from "@/components/auth/login-modal";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe } from "@/lib/social/client";
import { Logo } from "@/components/brand/logo";

/**
 * The top-left of every app page: the wordmark, then the four places.
 *
 *   Cipher   Discover ▾   Beads   Leaders   Profile
 *
 * One component, imported by the terminal and by Beads, so the bar cannot
 * read differently on two pages.
 *
 * The wordmark is in the SANS face, bold. The display face (Caacupé One) has
 * one weight and the browser would fake a bold on it.
 */

/* Top, then Trending, first (31 Dec 2026, the user); Major and Cipher
   verified kept after them. */
export const DISCOVER_LISTS = [
  { key: "top", label: "Top" },
  { key: "trending", label: "Trending" },
  { key: "major", label: "Major" },
  { key: "verified", label: "Cipher verified" },
] as const;

const item = (on: boolean) =>
  `shrink-0 whitespace-nowrap rounded-lg px-2 py-1 font-sans text-[13px] font-semibold transition-colors sm:px-2.5 ${
    on ? "bg-line text-champagne" : "text-ash hover:bg-line/50 hover:text-champagne"
  }`;

/**
 * `deck` is the terminal's header of 21 Dec 2026 (the user's design): the
 * real logo instead of the word, and Trade as the first link because the
 * terminal is a page you can be on.
 */
export function TopNav({ deck = false }: { deck?: boolean } = {}) {
  const path = usePathname() ?? "";
  /* Logged in, the logo goes to your home page; logged out, to the front page. */
  const { authenticated } = usePrivy();
  return (
    <div className={`flex min-w-0 items-center ${deck ? "gap-3 sm:gap-6" : "gap-2 sm:gap-4"}`}>
      <Link
        href={authenticated ? "/home" : "/"}
        aria-label="Cipher home"
        className="shrink-0 font-sans text-xl font-extrabold tracking-tight text-champagne"
      >
        {/* The drawn logo everywhere (31 Dec 2026, the user), not the word. */}
        <Logo bold className={deck ? "h-[26px] w-auto" : "h-[24px] w-auto"} />
      </Link>
      <nav className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
        {/* Logged in, Home sits right of the logo and goes to the same
            place: the profile home with the coin panel (31 Dec 2026, the user). */}
        {authenticated && (
          <Link href="/home" className={item(path === "/home")}>
            Home
          </Link>
        )}
        {deck && (
          <Link href="/trade" className={item(path.startsWith("/trade"))}>
            Trade
          </Link>
        )}
        <Discover on={path.startsWith("/discover")} />
        <Link href="/beads" className={item(path.startsWith("/beads"))}>
          Beads
        </Link>
        <Link href="/traders" className={item(path.startsWith("/traders"))}>
          Leaderboard
        </Link>
        <Profile on={path.startsWith("/u/")} />
      </nav>
    </div>
  );
}

/**
 * Discover opens on hover (desktop) or tap (phone) to its three lists.
 * Clicking the word itself goes straight to Trending, so the menu is a
 * shortcut and never a required step.
 */
function Discover({ on }: { on: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <Link
        href="/discover"
        className={item(on)}
        onClick={(e) => {
          /* A touch has no hover: the first tap opens the menu. */
          if (!open && window.matchMedia("(hover: none)").matches) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        Discover <span className="text-[10px] text-mute">▾</span>
      </Link>
      {open && (
        /* pt-1 rather than a margin, so the pointer crosses no gap on its way
           down and the hover never drops. Fixed, so the scrolling nav row
           cannot clip it. */
        <div className="fixed z-50 pt-1" role="menu">
          <div className="w-44 overflow-hidden rounded-xl border border-line bg-panel shadow-xl">
            {DISCOVER_LISTS.map((l) => (
              <Link
                key={l.key}
                href={`/discover?list=${l.key}`}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 font-sans text-[13px] text-ash hover:bg-slate hover:text-champagne"
              >
                {l.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Your own page. Signed out, it opens sign-in. A profile has an address only
 * once it has a handle, which is fetched on the click rather than on every
 * page load.
 */
function Profile({ on }: { on: boolean }) {
  const { authenticated } = usePrivy();
  const { open } = useLoginModal();
  const liveToken = useLiveToken();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      className={item(on)}
      disabled={busy}
      onClick={async () => {
        if (!authenticated) return open();
        setBusy(true);
        const me = await liveToken().then(fetchMe);
        setBusy(false);
        if (me) router.push(`/u/${me.profile.handle}`);
      }}
    >
      Profile
    </button>
  );
}
