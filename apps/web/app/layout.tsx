import { AfterTrade } from "@/components/social/after-trade";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { Privy } from "./providers/privy";
import { LoginModalProvider } from "@/components/auth/login-modal";
import { EnsureWallet } from "@/components/auth/ensure-wallet";
import { ReferralCapture } from "@/components/auth/referral-capture";
import "./globals.css";
import "./phone.css";
import "./panel.css";

/*
 * Caacupé One by Magdalena Alonso Rebollo, OFL.
 *
 * Self-hosted rather than pulled from next/font/google, because Next 16's
 * font list predates this family and the import does not exist. The woff2
 * is the same file Google serves; self-hosting is what next/font does
 * internally anyway, and it removes a runtime request to a third party.
 *
 * SINGLE WEIGHT. There is no light or bold — never put font-light or
 * font-bold on display text or the browser synthesises one and it looks wrong.
 */
const display = localFont({
  src: "./fonts/CaacupeOne.woff2",
  variable: "--font-display",
  display: "swap",
});

/*
 * IBM Plex Sans, self-hosted for the same reason as the display face above.
 *
 * next/font/google downloads at build time, and when it cannot reach
 * fonts.googleapis.com it blocks for the full network timeout on every
 * compile before silently falling back to a system font — twelve seconds of
 * dead air, and the wrong typeface rendered. It failed exactly that way here
 * while curl reached the same host in 0.19s, so the network is not reliably
 * the problem and a build should not depend on it.
 *
 * This is the latin subset of Google's variable file, which is why one file
 * covers the whole 400-500 range rather than needing a weight each.
 */
/*
 * 27 Dec 2026, the user: the letters looked thin and hard to read next to
 * fomo (Aeonik 500) and apes (Nunito 600). Plex was loaded only to 500, so
 * every font-semibold was a faked bold. All text now uses Onest, the face the
 * numbers already use, as one family with real weights from 400 to 700.
 */
const sans = localFont({
  src: "./fonts/Onest-latin.woff2",
  variable: "--font-sans",
  weight: "400 700",
  display: "swap",
});

/*
 * Onest, for the coin's top bar only (23 Dec 2026, the user: "a catchy font,
 * close to Pump.fun's but not exactly that"). Pump.fun sets everything in
 * Geist; Onest is the same family of round, open grotesques without being
 * the same face. It carries tabular figures, so prices do not jitter as they
 * tick. Variable 400-700, latin subset, self-hosted like the two above.
 */
const head = localFont({
  src: "./fonts/Onest-latin.woff2",
  variable: "--font-head",
  weight: "400 700",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://cipherlabs.trade"),
  title: "Cipher | Prompt trading and copy trading on Solana",
  description:
    "Trade any Solana token in plain English. Follow proven traders, copy their moves, and verify every fill onchain.",
  /* Opened from an iPhone's Home Screen: full screen, no Safari bars. */
  appleWebApp: { capable: true, title: "Cipher", statusBarStyle: "black-translucent" },
};

/*
 * viewport-fit=cover lets the page use the whole screen around the notch;
 * the terminal pads itself back in with env(safe-area-inset-*). Zoom is
 * NOT disabled: people who need it must keep it.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#06070a",
  /*
   * Android Chrome draws the keyboard OVER the page by default, which hides
   * anything pinned to the bottom — Sana's bar is exactly there. This makes
   * the page shrink above the keyboard instead. iPhone ignores it and already
   * scrolls the focused box into view.
   */
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    /*
     * suppressHydrationWarning, on this one element and for one reason: code
     * that is not ours writes attributes onto <html> before React hydrates —
     * Privy's dialog library sets data-headlessui-focus-visible on the first
     * key press or click, and the wallpaper setting restores data-wallpaper.
     * Neither is in the server's HTML, so a visitor who touched the page
     * early got a hydration error in the console (and, in development, the
     * red "1 Issue" badge). It silences attribute differences on <html>
     * itself only; a mismatch anywhere beneath it is still reported.
     */
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${head.variable} h-full`}
      suppressHydrationWarning
    >
      {/* The live relay is asked for prices and boards on most pages; opening
          its connection while the page's code is still downloading takes the
          handshake off the first request (2 Jan 2027). */}
      {process.env.NEXT_PUBLIC_PRICE_RELAY && (
        <head>
          <link rel="preconnect" href={process.env.NEXT_PUBLIC_PRICE_RELAY} crossOrigin="anonymous" />
        </head>
      )}
      <body className="min-h-full antialiased">
        <Privy>
          <LoginModalProvider>
            {/* Renders nothing. Present on every page because the page a
                new user lands on after Google is "/", not the terminal. */}
            <EnsureWallet />
            {/* Renders nothing: remembers a ?ref= code and applies it on
                sign-in, whichever page the visitor signs in from. */}
            <ReferralCapture />
            {children}
            {/* "Add a post" for a few seconds after any trade fills. */}
            <AfterTrade />
          </LoginModalProvider>
        </Privy>
      </body>
    </html>
  );
}
