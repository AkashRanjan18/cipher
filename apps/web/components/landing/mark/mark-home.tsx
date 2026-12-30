import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AuthButton } from "@/components/auth/auth-button";
import { Logo } from "@/components/brand/logo";
import { Closing, Costs, Live, Trust } from "../sections";
import { Ticker } from "../ticker";
import { FeeSlider } from "./fee-slider";
import { GlowC } from "./glow-c";
import { Product } from "./product";
import { Social } from "./social";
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
        {/* The design's 1440x900 frame: the words and the one button sit
            inside the C, a little above its centre. */}
        <section className="m-hero relative isolate flex min-h-[100svh] flex-col text-center">
          {/* The C paints the whole first screen so its navy runs on under the
              coin strip with no seam; glow-gl.tsx centres the ring on the
              space between the nav and the strip. */}
          <GlowC />
          <div className="relative flex flex-1 flex-col items-center px-5">
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center pb-[4svh] pt-[72px]">
            <p className="mb-[18px] text-[12px] uppercase tracking-[0.18em] text-[#9cc2ff] sm:text-[15px]">
              Prompt · Copy · Onchain
            </p>
            <h1 className="text-[clamp(46px,12vw,80px)] font-medium leading-[0.98] tracking-[-0.0272em] text-white lg:text-[clamp(64px,min(5.4vw,9svh),96px)]">
              From thoughts
              <br />
              to trade.
            </h1>
            <p className="mt-6 max-w-[280px] text-pretty text-[14px] leading-[1.45] tracking-[0.012em] text-[#c3cee6] sm:max-w-[500px] sm:text-[17.5px]">
              Trade meme coins in plain words. Follow traders, read why they trade, copy them, and check every real fill onchain.
            </p>
            {/* One button, under the paragraph (31 Dec 2026): Explore traders
                is gone from here; the nav's Copy trading leads there. */}
            <Link
              href="/trade"
              className="mt-8 inline-flex h-12 items-center rounded-full bg-[#f8f9fc] px-6 text-[17.5px] font-[450] tracking-[0.012em] text-[#121317] transition-colors hover:bg-white"
            >
              Start trading
            </Link>
          </div>
          </div>
          {/* The moving coin strip lives on the first screen, along its foot
              (31 Dec 2026, the user: "the top page only"). */}
          <div className="relative z-10">
            <Ticker />
          </div>
        </section>
        <section id="orders" className="mx-auto max-w-[1440px] scroll-mt-20 px-5 pb-16 pt-20 sm:px-10 sm:max-lg:max-w-[560px] lg:pb-28 lg:pt-28">
          <h2 className="mb-9 text-balance text-[clamp(32px,3.9vw,54px)] font-normal leading-[1.04] tracking-[-0.035em] lg:mb-24">
            Type an order. See what Cipher does with it.
          </h2>
          <Trade />
        </section>
        <Facts />
        <Product />
        <Social />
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
  /* The user's five (29 Dec 2026), replacing Product / Traders / Beads /
     About. Each is a section of this page, so the nav reads the page top to
     bottom: what Cipher is, saying a trade, the social side, rewards,
     questions. Traders and Beads stay reachable from the page itself. */
  const links: [string, string][] = [
    ["About", "#about"],
    ["Prompt trading", "#orders"],
    ["Copy trading", "#social"],
    ["Rewards", "#rewards"],
    ["FAQs", "#faq"],
  ];
  return (
    <header className="m-nav fixed inset-x-0 top-0 z-40 flex h-[72px] items-center justify-between gap-6 px-5 lg:h-16 lg:px-[5vw]">
      <div className="flex items-center gap-10">
        <Link href="/" className="shrink-0" aria-label="Cipher home">
          <Logo bold className="h-[28px] w-auto text-(--ice) lg:h-[32px]" />
        </Link>
        <nav className="hidden gap-0.5 xl:flex">
          {links.map(([t, h]) => (
            /* A plain anchor: every stop is on this page, and next/link's
               same-page hash navigation did not scroll (29 Dec 2026). */
            <a key={t} href={h} className="rounded-full px-3.5 py-2 text-[16.5px] font-medium tracking-[0.009em] text-[#f8f9fc] transition-colors hover:bg-white/10">
              {t}
            </a>
          ))}
        </nav>
      </div>
      <div className="flex items-center gap-2.5">
        <AuthButton
          variant="ghost"
          label="Log in"
          className="m-login-solid h-[36px] whitespace-nowrap rounded-full px-5 text-[15px] font-[450]"
        />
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
    <section id="about" className="mx-auto grid max-w-[1280px] scroll-mt-20 grid-cols-2 gap-x-8 gap-y-9 px-6 py-14 sm:px-10 lg:grid-cols-4 lg:py-16">
      {facts.map(([a, b]) => (
        <div key={a}>
          <p className="text-[28px] font-medium tracking-[-0.035em] sm:text-[38px] text-(--ice)">{a}</p>
          <p className="mt-2 text-[14.5px] leading-normal text-(--soft)">{b}</p>
        </div>
      ))}
    </section>
  );
}
