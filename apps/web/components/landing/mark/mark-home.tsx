import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AuthButton } from "@/components/auth/auth-button";
import { Logo, Mark } from "@/components/brand/logo";
import { Closing, Costs, Live, Trust } from "../sections";
import { Ticker } from "../ticker";
import { FeeSlider } from "./fee-slider";
import { Halo } from "./halo";
import { Product } from "./product";
import { Story } from "./story";
import { Trade } from "./trade";
import "./mark.css";

/**
 * The homepage (20 Dec 2026), first screen built from the user's own design:
 * made in Claude Design, every size theirs, with the user's real logo, larger.
 * On 21 Dec the user swapped the sky for the navy of the old terminal
 * wallpaper and a glowing ring after Google DeepMind's (halo.tsx). The ring
 * moves; that is the user's call and reverses "nothing moves" on this screen.
 *
 *   1. the ring, the C, the headline, two buttons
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
        <section className="m-hero relative isolate flex min-h-[100svh] flex-col items-center px-5 pb-16 pt-[max(112px,16svh)] text-center">
          <Halo />
          <div className="m-box relative z-10 grid size-[104px] place-items-center lg:size-[clamp(100px,8vw,136px)]">
            <Mark className="h-[62%] w-auto text-(--ice)" />
          </div>
          <h1 className="relative z-10 mt-8 text-[clamp(46px,13.2vw,88px)] font-medium leading-[0.96] tracking-[-0.055em] text-(--ice) lg:text-[clamp(80px,min(6.15vw,11svh),124px)]">
            From thoughts
            <br />
            to trade.
          </h1>
          <p className="relative z-10 mt-[26px] max-w-[480px] text-pretty text-[17px] font-light leading-[1.55] text-[#aebad2] lg:text-[19px]">
            Prompt trading, social trading and copy trading — with every fill onchain, in plain sight.
          </p>
          <div className="relative z-10 mt-10 flex flex-wrap justify-center gap-3">
            <Link
              href="/trade"
              className="inline-flex h-[51px] items-center rounded-full bg-(--ice) px-7 text-[16px] font-medium text-[#070b18] transition-colors hover:bg-white"
            >
              Start trading
            </Link>
            <Link
              href="/traders"
              className="inline-flex h-[51px] items-center rounded-full border border-[#e4ecff3d] bg-[#0a0e1a73] px-7 text-[16px] font-medium text-(--ice) transition-colors hover:border-white/45"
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
  const links: [string, string][] = [
    ["Discover", "/discover"],
    ["Beads", "/beads"],
    ["Traders", "/traders"],
    ["Fees", "#fees"],
    ["FAQ", "#faq"],
  ];
  return (
    <header className="m-nav fixed inset-x-0 top-0 z-40 flex h-[72px] items-center justify-between gap-6 px-5 lg:h-[104px] lg:px-[5vw]">
      <Link href="/" className="shrink-0">
        <Logo bold className="h-[34px] w-auto text-(--ice) lg:h-[42px]" />
      </Link>
      <nav className="hidden gap-9 md:flex">
        {links.map(([t, h]) => (
          <Link key={t} href={h} className="text-[15px] text-[#b9c4da] transition-colors hover:text-white">
            {t}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-1 lg:gap-2">
        <AuthButton variant="ghost" label="Log in" className="m-login h-11 whitespace-nowrap px-3 text-[14px] lg:px-4" />
        <Link
          href="/trade"
          className="inline-flex h-11 items-center whitespace-nowrap rounded-full border border-[#e4ecff38] bg-[#0a0e1a8c] px-5 text-[14px] font-medium text-(--ice) transition-colors hover:border-white/45"
        >
          {/* A phone has no room for both words beside the logo. */}
          Launch<span className="max-[429px]:hidden">&nbsp;terminal</span>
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
