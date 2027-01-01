import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AuthButton } from "@/components/auth/auth-button";
import { LEVEL_SHARES, REFERRAL_DISCOUNT } from "@/lib/account/paper";
import { Ticker } from "./ticker";
import { Console } from "./console";
import { Launches } from "./launches";
import { OrderChart } from "./order-chart";
import { DotField } from "./dot-field";
import "./home.css";

/**
 * The cipherlabs.trade homepage (19 Dec 2026, fifth pass).
 *
 * The user's brief: all blue, about five desktop screens long. The fourth
 * pass was ten, half pale and half navy. This one is a single blue from the
 * first pixel to the footer, and each screen does one job:
 *
 *   1. the claim, with Sana working beside it, and live prices under both
 *   2. coins launching right now
 *   3. the orders one sentence places, on a chart
 *   4. why to trust it, and copy trading
 *   5. what it costs, what people ask, and the way in
 *
 * Depth comes from lighter and darker navy and from hairlines, never from a
 * second colour. One bright blue marks the buttons.
 *
 * NOTHING ON IT IS INVENTED. Prices and launches are live. Every sentence
 * and its orders are checked against the real compiler by a test. The chart
 * is labelled a diagram. No user counts, volume claims or testimonials,
 * because cipher has none yet (CLAUDE.md: never render invented social proof).
 */

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function LandingSections() {
  return (
    <div className={`home ${GeistSans.variable} ${GeistMono.variable} bg-(--ground) text-white`}>
      <Nav />
      <Hero />
      <Live />
      <Orders />
      <Trust />
      <Costs />
      <Closing />
    </div>
  );
}

/* ── shared pieces ─────────────────────────────────────────────────────── */

/** One screen: the page frame, a hairline on top, the content column. */
function Screen({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section id={id} className="home-frame scroll-mt-12">
      <div className="mx-auto max-w-[1280px] border-t border-(--line) px-6 py-14 sm:px-10 lg:py-20">{children}</div>
    </section>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="text-balance text-[clamp(32px,3.9vw,54px)] font-normal leading-[1.04] tracking-[-0.035em]">{children}</h2>;
}

function Body({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`max-w-[520px] text-[16.5px] leading-[1.6] text-(--soft) ${className}`}>{children}</p>;
}

/** `solid` is the one action that matters: the bright blue, used for nothing else this size. */
function Btn({ href, children, solid }: { href: string; children: React.ReactNode; solid?: boolean }) {
  return (
    <Link
      href={href}
      className={`inline-flex h-11 items-center rounded-lg px-5 text-[14.5px] font-medium transition-colors ${
        solid ? "bg-(--blue) text-white hover:bg-(--blue-deep)" : "bg-(--pill) text-white hover:bg-(--pill-hover)"
      }`}
    >
      {children}
    </Link>
  );
}

/* ── navigation: floating pills, always in reach ──────────────────────── */

function Nav() {
  const links: [string, string][] = [
    ["Discover", "/discover"],
    ["Beads", "/beads"],
    ["Traders", "/traders"],
    ["Fees", "#fees"],
  ];
  const pill = "h-10 items-center rounded-lg bg-(--pill) px-4 transition-colors hover:bg-(--pill-hover)";
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-center justify-between px-4 pt-4 sm:px-8 sm:pt-5">
      <nav className="pointer-events-auto flex items-center gap-1.5">
        <Link href="/" className={`${pill} inline-flex text-[18px] font-extrabold tracking-[-0.03em]`}>
          Cipher
        </Link>
        {links.map(([t, h]) => (
          <Link key={t} href={h} className={`${pill} hidden text-[14px] font-medium md:inline-flex`}>
            {t}
          </Link>
        ))}
      </nav>
      <div className="pointer-events-auto flex items-center gap-1.5">
        <AuthButton variant="ghost" label="Log in" className="home-pill-auth" />
        <Link
          href="/trade"
          className="inline-flex h-10 items-center rounded-lg bg-(--blue) px-4 text-[14px] font-medium text-white transition-colors hover:bg-(--blue-deep)"
        >
          Launch
        </Link>
      </div>
    </header>
  );
}

/* ── 1. the claim, and the product proving it ─────────────────────────── */

function Hero() {
  return (
    <section className="home-frame relative flex flex-col overflow-hidden lg:min-h-[min(100svh,960px)]">
      {/* Kept to the right of the words, and off phones, where it would run through them. */}
      <div className="home-dots absolute inset-0 hidden opacity-70 lg:block">
        <DotField color="#7d9dff" count={420} />
      </div>
      <div className="relative mx-auto grid w-full max-w-[1280px] flex-1 items-center gap-12 px-6 pb-14 pt-32 sm:px-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16 lg:pb-12 lg:pt-28">
        <div>
          <h1 className="text-balance text-[clamp(46px,5.7vw,84px)] font-light leading-[0.99] tracking-[-0.05em]">
            Trade any Solana coin in one sentence.
          </h1>
          <Body className="mt-7">
            Type it or say it. Cipher places the buy, the stop and the targets together, and they keep working while you
            sleep. Your wallet stays yours.
          </Body>
          <div className="mt-9 flex flex-wrap gap-2">
            <Btn href="/trade" solid>
              Launch terminal
            </Btn>
            <Btn href="#live">Watch coins launch</Btn>
          </div>
          <p className="mt-5 text-[14px] text-(--soft)">Start with paper money. No sign-up needed.</p>
        </div>
        <Console />
      </div>
      <div className="relative border-t border-(--line) bg-(--ground)">
        <Ticker />
      </div>
    </section>
  );
}

/* ── 2. live launches ──────────────────────────────────────────────────── */

export function Live() {
  return (
    <Screen id="live">
      <div className="mb-10 grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end lg:gap-16">
        <H2>Coins launching right now.</H2>
        <Body className="lg:max-w-[440px]">
          Every new Solana coin from the second it is minted, with its market cap, holders and safety checks. Tap one and
          trade it.
        </Body>
      </div>
      <Launches />
    </Screen>
  );
}

/* ── 3. orders ─────────────────────────────────────────────────────────── */

function Orders() {
  const kinds: [string, string][] = [
    ["Stop loss", "stop at -20%"],
    ["Take profit", "sell half at 2x"],
    ["Limit buy", "buy $300 of WIF if it drops to $1.20"],
    ["Ladder", "sell 25% at 2x, 25% at 3x"],
    ["Trailing stop", "trail 15%"],
  ];
  return (
    <Screen id="orders">
      <div className="mb-12 grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end lg:gap-16">
        <H2>Your exits, set before you buy.</H2>
        <Body className="lg:max-w-[440px]">
          Jupiter&rsquo;s order network holds your stops and targets, so they fire with your tab closed. When one fills,
          the other cancels.
        </Body>
      </div>
      <div className="grid gap-10 lg:grid-cols-[1.45fr_1fr] lg:gap-14">
        <OrderChart />
        <div className="flex flex-col">
          <dl className="flex flex-1 flex-col border-t border-(--line)">
            {kinds.map(([k, s]) => (
              <div key={k} className="flex flex-1 flex-col justify-center border-b border-(--line) py-3.5">
                <dt className="text-[16.5px] font-medium">{k}</dt>
                <dd className="mono mt-1 text-[13.5px] text-(--soft)">{s}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[13.5px] text-(--soft)">Each resting order needs at least $10.</p>
        </div>
      </div>
    </Screen>
  );
}

/* ── 4. trust, and copy trading ────────────────────────────────────────── */

export function Trust() {
  const lines: [string, string][] = [
    ["Your wallet is yours.", "Cipher can\u2019t move your money and never holds it."],
    ["Every coin is checked before you buy.", "Top holders, the dev wallet, snipers, bundles and mint rights."],
    ["If cipher won\u2019t do something, it says so.", "It tells you why, and what would work instead."],
    ["Every trade keeps its sentence.", "The words that placed it, beside its signature on Solana."],
  ];
  const copy: [string, string, string][] = [
    ["Ranked on", "Their own profit", "Profit of the people copying them"],
    ["Your copy fills", "After the leader", "In the same swap, at the same price"],
    ["A leader is paid", "Varies", "10% of your profit, only above your previous best"],
  ];
  return (
    <Screen id="trust">
      <H2>Nothing happens behind your back.</H2>
      <div className="mt-12 grid gap-x-14 gap-y-9 sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-10">
        {lines.map(([a, b]) => (
          <div key={a} className="trust-line border-t border-(--blue)/60 pt-5">
            <p className="text-balance text-[20px] font-medium leading-[1.25] tracking-[-0.02em]">{a}</p>
            <p className="mt-3 text-[15.5px] leading-[1.55] text-(--soft)">{b}</p>
          </div>
        ))}
      </div>

      <div id="copy" className="mt-20 grid scroll-mt-24 gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:gap-16">
        <div>
          <h3 className="text-balance text-[clamp(26px,2.7vw,36px)] font-normal leading-[1.1] tracking-[-0.03em]">
            Copy traders ranked on what they made you.
          </h3>
          <Body className="mt-5">
            Anyone can fake their own gains. Nobody can fake the profit of the people following them.
          </Body>
          <p className="mt-5 text-[15px] text-(--soft)">
            Copying is coming soon.{" "}
            <Link href="/traders" className="font-medium text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">
              Follow traders today
            </Link>
          </p>
        </div>
        <table className="w-full self-start text-left text-[15.5px]">
          <thead>
            <tr className="text-[14px] text-(--soft)">
              <th className="w-[27%] pb-3 font-normal" />
              <th className="w-[28%] pb-3 pr-4 font-normal">Elsewhere</th>
              <th className="pb-3 font-medium text-white">Cipher</th>
            </tr>
          </thead>
          <tbody>
            {copy.map(([q, them, us]) => (
              <tr key={q} className="border-t border-(--line) align-top">
                <td className="py-4 pr-4 text-(--soft)">{q}</td>
                <td className="py-4 pr-4 text-(--soft)">{them}</td>
                <td className="py-4">{us}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Screen>
  );
}

/* ── 5. fees (read from the code that charges them), referrals, questions ─ */

/** `calculator` goes between the fee heading and its table. */
export function Costs({ calculator }: { calculator?: React.ReactNode }) {
  const bands: [string, string][] = [
    ["Up to $100", "$1"],
    ["Over $100", "1%"],
  ];
  const qa: [string, string][] = [
    ["What can I trade?", "Any Solana token: new launches on their bonding curve, graduated tokens, and established assets such as SOL, JUP and BONK."],
    ["What happens if an order is unclear?", "Cipher asks for clarification before acting. If an order cannot be executed, it is declined with the reason."],
    ["Do stop losses execute when I am offline?", "Yes. Live stops and targets are held by Jupiter\u2019s trigger service in your own vault and execute whether or not Cipher is open."],
    ["Is there a mobile app?", "Cipher runs in your phone\u2019s browser. Add it to your Home Screen for an app-like experience, on the same account as desktop."],
  ];
  return (
    <Screen id="fees">
      <div className="grid gap-16 lg:grid-cols-2 lg:gap-20">
        <div>
          <H2>Transparent pricing.</H2>
          <Body className="mt-5">The fee is included in your order amount. A $500 order costs $500 in total.</Body>
          {calculator}
          <dl className="mt-9 border-t border-(--line)">
            {bands.map(([a, b]) => (
              <div key={a} className="flex items-baseline justify-between border-b border-(--line) py-3.5 text-[16px]">
                <dt>{a}</dt>
                <dd className="mono">{b}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div>
          {/* Rewards and FAQs are the homepage nav's own stops (29 Dec 2026). */}
          <h3 id="rewards" className="scroll-mt-24 text-[clamp(26px,2.7vw,36px)] font-normal leading-[1.1] tracking-[-0.03em]">Referrals and rewards.</h3>
          <p className="mt-5 text-[16.5px] leading-[1.6] text-(--soft)">
            Referred traders receive <b className="font-medium text-white">{pct(REFERRAL_DISCOUNT)} off</b> every trade. You
            earn <b className="font-medium text-white">{pct(LEVEL_SHARES[0])} of their fees</b> for as long as they trade.
            Your referral link is on your profile.
          </p>
          {/* The rewards pool (the user's call, 29 Dec 2026). cipher: nothing
              scores accounts or pays this out yet; build both before the
              first payout is due. */}
          <p className="mt-5 text-[16.5px] leading-[1.6] text-(--soft)">
            <b className="font-medium text-white">10% of platform revenue</b> is distributed to Cipher&apos;s top accounts, based on
            trading performance and community engagement.
          </p>
          <div id="faq" className="mt-10 scroll-mt-24 border-t border-(--line)">
            {qa.map(([q, a]) => (
              <details key={q} className="group border-b border-(--line)">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-[16.5px]">
                  {q}
                  <span aria-hidden className="text-[20px] font-light text-(--soft) transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="pb-5 text-[15.5px] leading-relaxed text-(--soft)">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </Screen>
  );
}

/* ── the way in, and the footer ────────────────────────────────────────── */

export function Closing({ title = "From thoughts to trade.", stage }: { title?: React.ReactNode; stage?: React.ReactNode }) {
  const links: [string, string][] = [
    ["Terminal", "/trade"],
    ["Discover", "/discover"],
    ["Beads", "/beads"],
    ["Traders", "/traders"],
    ["Fees", "#fees"],
  ];
  return (
    <section className="home-frame">
      <div className="mx-auto max-w-[1280px] border-t border-(--line) px-6 pb-9 pt-14 sm:px-10">
        {stage ?? (
        <div className="flex flex-wrap items-end justify-between gap-8">
          <h2 className="text-balance text-[clamp(34px,4vw,56px)] font-light leading-[1] tracking-[-0.045em]">{title}</h2>
          <Btn href="/trade" solid>
            Launch terminal
          </Btn>
        </div>
        )}
        <footer className="mt-12 flex flex-wrap items-baseline justify-between gap-x-10 gap-y-5 border-t border-(--line) pt-7 text-[13.5px] text-(--soft)">
          <p>© 2027 Cipher Labs. Digital assets are volatile and can lose all value. Nothing on this site is financial advice.</p>
          <nav className="flex flex-wrap gap-x-6 gap-y-2">
            {links.map(([t, h]) => (
              <Link key={t} href={h} className="hover:text-white">
                {t}
              </Link>
            ))}
          </nav>
        </footer>
      </div>
    </section>
  );
}
