import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AuthButton } from "@/components/auth/auth-button";
import { Logo, Mark } from "@/components/brand/logo";
import { Closing, Costs, Live, Trust } from "../sections";
import { Ticker } from "../ticker";
import { FeeSlider } from "./fee-slider";
import { GlowC } from "./glow-c";
import { Product } from "./product";
import { Story } from "./story";
import { Trade } from "./trade";
import "./mark.css";

/**
 * The homepage (20 Dec 2026), first screen built from the user's own design:
 * made in Claude Design. On 21 Dec 2026 the user finalised "E · Glowing C
 * (Prussian blue)": a glowing C round the headline (glow-c.tsx), drawn as the
 * real logo, softer, and moving unevenly. It moves; that is the user's call
 * and reverses "nothing moves" on this screen.
 *
 *   1. the glowing C, the headline inside it, two buttons
 *   2. live prices, then a prompt bar anyone can type in (trade.tsx)
 *   3. the real screens (product.tsx)
 *   4. one sentence followed from buy to exit as you scroll (story.tsx)
 *   5. the launch board, live
 *   6. safety and copy trading
 *   7. fees you can work out yourself (fee-slider.tsx), referrals, questions
 *
 * No user counts, volumes, awards or quotes: cipher has none yet.
 */
export function MarkHome() {
  return (
    <div className={`home home6 ${GeistSans.variable} ${GeistMono.variable} bg-(--ground) text-white`}>
      <Nav />
      <main>
        {/* Sizes are the design's at 1440x900, and scale a little with the
            window so a larger screen does not leave the words small. */}
        {/* The design's 1440x900 frame: the words sit inside the C, a little
            above its centre; the buttons sit at the foot of the screen. */}
        <section className="m-hero relative isolate flex min-h-[100svh] flex-col items-center px-5 text-center">
          <GlowC />
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center pb-[6svh] pt-[72px]">
            <p className="mb-[18px] text-[12px] uppercase tracking-[0.18em] text-[#9cc2ff] sm:text-[15px]">
              Prompt · Social · Copy · Onchain
            </p>
            <h1 className="text-[clamp(44px,11.5vw,76px)] font-medium leading-[0.98] tracking-[-0.05em] text-white lg:text-[clamp(76px,min(5.3vw,9.5svh),104px)]">
              From thoughts
              <br />
              to trade.
            </h1>
            <p className="mt-[22px] max-w-[290px] text-pretty text-[14px] sm:max-w-[380px] leading-[1.5] text-[#b9c8e6] sm:text-[16px]">
              Say the trade in plain words. Follow traders, read why they trade, and check every fill onchain.
            </p>
          </div>
          <div className="relative z-10 mb-[44px] flex flex-wrap justify-center gap-2.5">
            <Link
              href="/trade"
              className="inline-flex items-center rounded-full bg-[#f2f6ff] px-[30px] py-4 text-[18px] font-medium text-[#061233] transition-colors hover:bg-white sm:text-[20px]"
            >
              Start trading
            </Link>
            <Link
              href="/traders"
              className="inline-flex items-center rounded-full border border-[#9cc2ff59] bg-[#9cc2ff38] px-[30px] py-4 text-[18px] font-medium text-(--ice) transition-colors hover:bg-[#9cc2ff4d] sm:text-[20px]"
            >
              Explore traders
            </Link>
          </div>
        </section>
        <div className="border-y border-(--line)">
          <Ticker />
        </div>
        <section id="orders" className="mx-auto max-w-[1440px] scroll-mt-20 px-5 pb-16 pt-20 sm:px-10 sm:max-lg:max-w-[560px] lg:pb-28 lg:pt-28">
          <h2 className="mb-9 text-balance text-[clamp(32px,3.9vw,54px)] font-normal leading-[1.04] tracking-[-0.035em] lg:mb-24">
            Type an order. See what Cipher does with it.
          </h2>
          <Trade />
        </section>
        <Facts />
        <Product />
        <Story />
        <Live />
        <Trust />
        <Costs calculator={<FeeSlider />} />
      </main>
      <div className="m-close relative isolate overflow-hidden">
        <Closing title="Say your first trade." />
      </div>
    </div>
  );
}

function Nav() {
  /* The design's four. Product and About are sections of this page; the
     design's "Read the docs" has nothing behind it yet, so that pill is
     Log in, which does. */
  const links: [string, string][] = [
    ["Product", "#product"],
    ["Traders", "/traders"],
    ["Beads", "/beads"],
    ["About", "#faq"],
  ];
  return (
    <header className="m-nav fixed inset-x-0 top-0 z-40 flex h-[72px] items-center justify-between gap-6 px-5 lg:h-[100px] lg:px-[6vw]">
      <div className="flex items-center gap-[72px]">
        <Link href="/" className="shrink-0" aria-label="Cipher home">
          <Logo bold className="h-[28px] w-auto text-(--ice) lg:h-[32px]" />
        </Link>
        <nav className="hidden gap-10 md:flex">
          {links.map(([t, h]) => (
            <Link key={t} href={h} className="text-[17px] font-medium text-(--ice) transition-colors hover:text-white">
              {t}
            </Link>
          ))}
        </nav>
      </div>
      <div className="flex items-center gap-2.5">
        <AuthButton
          variant="ghost"
          label="Log in"
          className="m-login m-pill h-11 whitespace-nowrap px-5 text-[15px] lg:h-12 lg:text-[16px]"
        />
        <Link
          href="/trade"
          className="m-pill inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-5 text-[15px] font-medium text-(--ice) lg:h-12 lg:text-[16px]"
        >
          <Mark className="h-[15px] w-auto" />
          {/* A phone has no room for both words beside the logo. */}
          <span>
            Launch<span className="max-[429px]:hidden">&nbsp;terminal</span>
          </span>
        </Link>
      </div>
    </header>
  );
}

/* What the sections around it show but do not say. */
function Facts() {
  const facts: [string, string][] = [
    ["1 sentence", "The buy, the stop and the targets, placed together."],
    ["24/7", "Real-money stops and targets fire with your tab closed. $10 minimum each."],
    ["Your keys", "Cipher never holds your coins."],
    ["$0 to start", "Practise with paper money. No sign-up."],
  ];
  return (
    <section className="mx-auto grid max-w-[1280px] grid-cols-2 gap-x-8 gap-y-9 px-6 py-14 sm:px-10 lg:grid-cols-4 lg:py-16">
      {facts.map(([a, b]) => (
        <div key={a}>
          <p className="text-[28px] font-medium tracking-[-0.035em] sm:text-[38px] text-(--ice)">{a}</p>
          <p className="mt-2 text-[14.5px] leading-normal text-(--soft)">{b}</p>
        </div>
      ))}
    </section>
  );
}
