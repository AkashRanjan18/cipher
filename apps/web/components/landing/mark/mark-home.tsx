import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AuthButton } from "@/components/auth/auth-button";
import { Logo } from "@/components/brand/logo";
import { Closing, Costs } from "../sections";
import { Ticker } from "../ticker";
import { FeeSlider } from "./fee-slider";
import { GlowC } from "./glow-c";
import { CopyTrading } from "./copy-trading";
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
 *   2. a prompt bar anyone can type in (trade.tsx)
 *   3. what Cipher is, in six lines
 *   4. copy trading (copy-trading.tsx)
 *   5. fees you can work out yourself (fee-slider.tsx), referrals, questions
 *
 * Five screens in all (2 Jan 2027, the user: the page was twelve). The real
 * screens, the scrolling story and the live launch board were cut for
 * length; the user then asked for the screens (product.tsx) and the story
 * (story.tsx) back, so those two returned, tightened.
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
              Prompt trading · Copy trading · Solana
            </p>
            <h1 className="text-[clamp(46px,12vw,80px)] font-medium leading-[0.98] tracking-[-0.0272em] text-white lg:text-[clamp(64px,min(5.4vw,9svh),96px)]">
              From thoughts
              <br />
              to trade.
            </h1>
            <p className="mt-6 max-w-[280px] text-pretty text-[14px] leading-[1.45] tracking-[0.012em] text-[#c3cee6] sm:max-w-[500px] sm:text-[17.5px]">
              Trade any Solana token in plain English. Follow proven traders, copy their moves, and verify every fill onchain.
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
        <section id="orders" className="mx-auto max-w-[1440px] scroll-mt-20 px-5 pb-14 pt-16 sm:px-10 sm:max-lg:max-w-[560px] lg:pb-20 lg:pt-20">
          <h2 className="mb-9 text-balance text-[clamp(32px,3.9vw,54px)] font-normal leading-[1.04] tracking-[-0.035em] lg:mb-14">
            Describe the trade. Cipher places it.
          </h2>
          <Trade />
        </section>
        {/* Back on the user's word (2 Jan 2027): the screens, with the
            trading chart, and the trade followed up and down. */}
        <Product />
        <Story />
        <Facts />
        <CopyTrading />
        <Costs calculator={<FeeSlider />} />
      </main>
      <div className="m-close relative isolate overflow-hidden">
        {/* "Cipher" as the drawn logo, its C the symbol and bold
            (2 Jan 2027, the user). */}
        <Closing
          title={
            <>
              Start trading on{" "}
              <Logo bold className="inline-block h-[0.74em] w-auto translate-y-[0.02em] align-baseline" />
            </>
          }
        />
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

/* What Cipher is, in six lines (2 Jan 2027): replaces the four facts and
   the trust section. Label, then one sentence, the way trading products
   write it: short, plain, no first person. */
function Facts() {
  const facts: [string, string][] = [
    ["One-line orders", "Entry, stop loss and take-profit targets, placed together from a single sentence."],
    ["Always on", "Live stops and targets execute with your browser closed. $10 minimum per order."],
    ["Self-custody", "Your keys, your coins. Cipher never holds or moves your funds."],
    ["Checked before you buy", "Holder concentration, developer wallet and mint and freeze authority on every token."],
    ["Every trade on record", "The order text is stored beside its transaction signature on Solana."],
    ["Paper trading", "Start with $10,000 in paper money. No sign-up required."],
  ];
  return (
    <section id="about" className="home-frame scroll-mt-20">
      {/* Each in its own rounded card (2 Jan 2027, the user). */}
      <div className="mx-auto grid max-w-[1280px] gap-4 border-t border-(--line) px-6 py-14 sm:grid-cols-2 sm:px-10 lg:grid-cols-3 lg:gap-5 lg:py-20">
        {facts.map(([a, b]) => (
          <div key={a} className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 lg:p-7">
            <p className="text-[12.5px] font-medium uppercase tracking-[0.16em] text-[#9cc2ff]">{a}</p>
            <p className="mt-3 max-w-[360px] text-[16.5px] leading-[1.5] text-(--ice)">{b}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
