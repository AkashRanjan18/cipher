import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { AuthButton } from "@/components/auth/auth-button";
import { REFERRAL_DISCOUNT, REFERRER_SHARE } from "@/lib/account/paper";
import { EXAMPLES } from "@/lib/landing/examples";
import { Ticker } from "./ticker";
import { Console } from "./console";
import { Launches } from "./launches";
import { OrderChart } from "./order-chart";
import { DotField } from "./dot-field";
import "./home.css";

/**
 * The cipherlabs.trade homepage (19 Dec 2026, fourth pass).
 *
 * The third pass's content, which the user liked, in a layout taken from
 * Hyperliquid's homepage, which the user called the most sophisticated:
 *
 *   - a pale page with one framed column: every section sits between the
 *     same two hairlines, so the page reads as one ruled document
 *   - floating pill navigation instead of a bar
 *   - a large, light-weight headline with the pitch set beside it
 *   - a full-width navy band with a slow dot field, the product inside it
 *   - figures set large with small upper-case labels
 *   - lists as hairline rows, not cards
 *   - one navy band of numbered statements for the values
 *
 * Cipher's own blue and navy, never Hyperliquid's mint and green, logo or words.
 *
 * NOTHING ON IT IS INVENTED. Prices and launches are live. Every sentence
 * and its orders are checked against the real compiler by a test. The chart
 * is labelled a diagram. No user counts, volume claims or testimonials,
 * because cipher has none yet (CLAUDE.md: never render invented social proof).
 */

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function LandingSections() {
  return (
    <div className={`home ${GeistSans.variable} ${GeistMono.variable} bg-(--paper) text-(--ink)`}>
      <Nav />
      <Hero />
      <Band />
      <Figures />
      <Live />
      <Orders />
      <Values />
      <Record />
      <Copy />
      <Fees />
      <Faq />
      <Closing />
    </div>
  );
}

/* ── the frame ─────────────────────────────────────────────────────────── */

/** The ruled column every section sits in. `dark` switches the rule colour for navy bands. */
function Col({ children, dark, className = "" }: { children: React.ReactNode; dark?: boolean; className?: string }) {
  return (
    <div className={`mx-auto w-full max-w-[1100px] border-x ${dark ? "border-(--n-line)" : "border-(--line)"} ${className}`}>
      {children}
    </div>
  );
}

/** The inset text sits at inside the column. */
const PAD = "px-6 sm:px-12 lg:px-20";

/** A light section: page frame, ruled column, a hairline across the column on top. */
function Light({ id, children, top = true }: { id?: string; children: React.ReactNode; top?: boolean }) {
  return (
    <section id={id} className="home-frame scroll-mt-20">
      <Col>
        <div className={`${PAD} py-24 sm:py-28 ${top ? "border-t border-(--line)" : ""}`}>{children}</div>
      </Col>
    </section>
  );
}

function Eyebrow({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <p className={`text-[12.5px] font-medium uppercase tracking-[0.08em] ${dark ? "text-(--n-mute)" : "text-(--mute)"}`}>
      {children}
    </p>
  );
}

function H2({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <h2
      className={`mt-5 max-w-[760px] text-[clamp(32px,4.2vw,50px)] font-normal leading-[1.06] tracking-[-0.035em] ${dark ? "text-white" : "text-(--ink)"}`}
    >
      {children}
    </h2>
  );
}

function Body({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <p className={`mt-6 max-w-[640px] text-[17px] leading-[1.6] ${dark ? "text-(--n-mute)" : "text-(--mute)"}`}>{children}</p>;
}

/** Small upper-case button, Hyperliquid-style. `solid` is the one action that matters. */
function Btn({ href, children, solid }: { href: string; children: React.ReactNode; solid?: boolean }) {
  return (
    <Link
      href={href}
      className={`inline-flex h-11 items-center gap-2 rounded-lg px-4 text-[13px] font-medium uppercase tracking-[0.04em] transition-colors ${
        solid ? "bg-(--blue) text-white hover:bg-(--blue-deep)" : "bg-(--pill) text-(--ink) hover:bg-(--pill-hover)"
      }`}
    >
      {children}
      <span aria-hidden>↗</span>
    </Link>
  );
}

/** A hairline list row with a label column, the way Hyperliquid lists its apps and press. */
function Row({ k, children }: { k: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-(--line) py-5 sm:grid-cols-[180px_1fr] sm:gap-8">
      <div className="text-[12.5px] font-medium uppercase tracking-[0.06em] text-(--mute) sm:pt-[3px]">{k}</div>
      <div className="text-[16px] leading-relaxed text-(--ink)">{children}</div>
    </div>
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
  const pill = "h-10 items-center rounded-lg bg-(--pill) px-4 shadow-[0_1px_2px_rgba(10,21,48,0.06)] transition-colors hover:bg-(--pill-hover)";
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-center justify-between px-4 pt-4 sm:px-8 sm:pt-5">
      <nav className="pointer-events-auto flex items-center gap-1.5">
        <Link href="/" className={`${pill} inline-flex text-[18px] font-extrabold tracking-[-0.03em] text-(--ink)`}>
          Cipher
        </Link>
        {links.map(([t, h]) => (
          <Link key={t} href={h} className={`${pill} hidden text-[12.5px] font-medium uppercase tracking-[0.05em] text-(--ink) md:inline-flex`}>
            {t}
          </Link>
        ))}
      </nav>
      <div className="pointer-events-auto flex items-center gap-1.5">
        <AuthButton variant="ghost" label="Log in" className="home-pill-auth" />
        <Link
          href="/trade"
          className="inline-flex h-10 items-center rounded-lg bg-(--blue) px-4 text-[12.5px] font-medium uppercase tracking-[0.05em] text-white transition-colors hover:bg-(--blue-deep)"
        >
          Launch
        </Link>
      </div>
    </header>
  );
}

/* ── 1. hero: the claim large and light, the pitch beside it ──────────── */

function Hero() {
  return (
    <section className="home-frame">
      <div className="mx-auto grid max-w-[1440px] gap-10 px-6 pb-20 pt-36 sm:px-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-16 lg:pb-28 lg:pt-44">
        <h1 className="text-[clamp(46px,6.4vw,92px)] font-light leading-[1.0] tracking-[-0.05em] text-(--ink)">
          Trade any Solana coin in one sentence.
        </h1>
        <div className="max-w-[440px]">
          <p className="text-[17px] leading-[1.6] text-(--ink)/80">
            Type it or say it. Cipher places the buy, the stop and the targets together, and they keep working while you
            sleep. Non-custodial, on Solana.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            <Btn href="/trade" solid>
              Launch terminal
            </Btn>
            <Btn href="#live">Watch coins launch</Btn>
          </div>
          <p className="mt-5 text-[13px] text-(--mute)">Try it with paper money first. No sign-up needed.</p>
        </div>
      </div>
    </section>
  );
}

/* ── 2. the band: navy, dots drifting, the product working in it ──────── */

function Band() {
  return (
    <section className="home-frame home-frame-dark relative overflow-hidden bg-(--n-950)">
      <div className="absolute inset-0 opacity-90">
        <DotField color="#7d9dff" count={360} />
      </div>
      <Col dark className="relative">
        <div className={`${PAD} py-20 sm:py-24`}>
          <div className="mx-auto max-w-[660px]">
            <p className="mb-4 text-center text-[12.5px] font-medium uppercase tracking-[0.08em] text-(--n-mute)">
              Sana · the prompt bar, reading
            </p>
            <Console />
          </div>
        </div>
      </Col>
    </section>
  );
}

/* ── 3. figures, then the live price row ──────────────────────────────── */

function Figures() {
  const facts: [string, string, string][] = [
    ["", "1", "Sentence per trade"],
    ["", "24/7", "Stops and targets live"],
    ["", "0.05%", "Lowest fee, majors"],
    ["$", "10", "Minimum resting order"],
  ];
  return (
    <section className="home-frame">
      <Col>
        <div className={`${PAD} grid grid-cols-2 gap-y-8 py-9 lg:grid-cols-4`}>
          {facts.map(([pre, v, l]) => (
            <div key={l}>
              <p className="text-[30px] font-normal leading-none tracking-[-0.03em] text-(--ink)">
                {pre && <span className="mr-1 text-(--mute)">{pre}</span>}
                {v}
              </p>
              <p className="mt-2.5 text-[12px] font-medium uppercase tracking-[0.06em] text-(--mute)">{l}</p>
            </div>
          ))}
        </div>
        <div className="border-t border-(--line)">
          <Ticker />
        </div>
      </Col>
    </section>
  );
}

/* ── 4. live launches, in a navy panel flush to the column ────────────── */

function Live() {
  return (
    <section id="live" className="home-frame scroll-mt-20">
      <Col>
        <div className={`${PAD} border-t border-(--line) pb-14 pt-24 sm:pt-28`}>
          <Eyebrow>Beads · live</Eyebrow>
          <H2>Coins launching right now.</H2>
          <Body>
            Every new Solana coin from the second it is minted, with market cap, holders and safety checks. Tap one and
            trade it.
          </Body>
          <div className="mt-8">
            <Btn href="/beads">Open Beads</Btn>
          </div>
        </div>
        <div className="bg-(--n-950) px-4 py-6 sm:px-8 sm:py-8">
          <Launches />
        </div>
      </Col>
    </section>
  );
}

/* ── 5. orders ─────────────────────────────────────────────────────────── */

function Orders() {
  const kinds: [string, string][] = [
    ["Stop loss", "stop at -20%"],
    ["Take profit", "sell half at 2x"],
    ["Limit buy", "buy $300 of WIF if it drops to $1.20"],
    ["Ladder", "sell 25% at 2x, 25% at 3x"],
    ["Trailing stop", "trail 15%"],
  ];
  return (
    <section id="orders" className="home-frame scroll-mt-20">
      <Col>
        <div className={`${PAD} border-t border-(--line) pt-24 sm:pt-28`}>
          <Eyebrow>Stop loss · take profit · limits</Eyebrow>
          <H2>Your exits, set before you buy.</H2>
          <Body>
            Every order a professional uses, written the way you would say it. Stops and targets on the same coins cancel
            each other when one fills. They rest on Jupiter&rsquo;s order network, so they fire with your tab closed.
          </Body>
          <div className="mt-12 border-t border-(--line)">
            {kinds.map(([k, s]) => (
              <Row key={k} k={k}>
                <span className="mono text-[15px]">&ldquo;{s}&rdquo;</span>
              </Row>
            ))}
          </div>
          <p className="mt-6 text-[13.5px] text-(--mute)">Each resting order needs at least $10.</p>
        </div>
        <div className="mt-14 bg-(--n-950) px-4 py-6 sm:px-8 sm:py-8">
          <OrderChart />
        </div>
      </Col>
    </section>
  );
}

/* ── 6. values: numbered statements on a navy band ─────────────────────── */

function Values() {
  const lines: [string, string][] = [
    ["Your wallet is yours.", "Cipher can’t move your money and never holds it."],
    ["Every coin is checked before you buy:", "top holders, the dev wallet, snipers, bundles and mint rights."],
    ["If cipher won’t do something, it says so,", "and tells you why and what would work instead."],
    ["Every trade keeps the sentence that placed it", "beside its signature on Solana."],
  ];
  return (
    <section className="home-frame home-frame-dark home-values relative overflow-hidden">
      <Col dark>
        <div className={`${PAD} py-24 sm:py-32`}>
          <Eyebrow dark>Transparency</Eyebrow>
          <div className="mt-12 space-y-12 sm:space-y-14">
            {lines.map(([a, b], k) => (
              <div key={a} className="relative">
                <span className="mono mb-4 inline-grid h-6 w-7 place-items-center rounded-[4px] bg-white/10 text-[11px] text-(--n-text) lg:absolute lg:-left-14 lg:top-2 lg:mb-0">
                  {String(k + 1).padStart(2, "0")}
                </span>
                <p className="max-w-[820px] text-[clamp(24px,3vw,38px)] font-light leading-[1.22] tracking-[-0.025em] text-white">
                  {a} <span className="text-(--n-mute)">{b}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      </Col>
    </section>
  );
}

/* ── 7. the trade record: what every fill keeps ────────────────────────── */

/** Readback labels in words, for the record's "Read as" line. */
const READ: Record<string, string> = { BUY: "a buy", THEN: "a take-profit", STOP: "a stop loss", WHEN: "a limit" };

function Record() {
  const ex = EXAMPLES[0];
  return (
    <Light top={false}>
      <Eyebrow>Trade record</Eyebrow>
      <H2>Receipts, not promises.</H2>
      <Body>What cipher keeps for every trade you make. Check any of it yourself.</Body>
      <div className="mt-12 border-t border-(--line)">
        <Row k="Said">
          <span className="mono text-[15px]">&ldquo;{ex.say}&rdquo;</span>
        </Row>
        <Row k="Read as">{ex.orders.map((o) => READ[o.label] ?? o.label.toLowerCase()).join(", ")}</Row>
        <Row k="Signed by">Your own wallet</Row>
        <Row k="Signature">On Solana, linked to Solscan</Row>
        <Row k="Fee">Shown before, charged once</Row>
      </div>
    </Light>
  );
}

/* ── 8. copy trading ───────────────────────────────────────────────────── */

function Copy() {
  const rows: [string, string, string][] = [
    ["Ranked on", "their own profit", "the profit of the people copying them"],
    ["A copied trade fills", "after the leader's", "in the same swap, at the same price"],
    ["A leader is paid", "varies", "10% of your profit, only above your previous best"],
  ];
  return (
    <Light id="copy">
      <div className="flex flex-wrap items-center gap-3">
        <Eyebrow>Copy trading</Eyebrow>
        <span className="rounded-[4px] bg-(--pill) px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-(--mute)">
          Coming soon
        </span>
      </div>
      <H2>Follow traders ranked on what they made you.</H2>
      <Body>Anyone can fake their own gains. Nobody can fake the profit of the people following them.</Body>

      <div className="mt-12">
        <div className="hidden grid-cols-[180px_1fr_1.3fr] gap-8 border-b border-(--line) pb-3 text-[12px] font-medium uppercase tracking-[0.06em] text-(--mute) sm:grid">
          <span />
          <span>Typical leaderboard</span>
          <span className="text-(--ink)">Cipher</span>
        </div>
        {rows.map(([q, them, us]) => (
          <div key={q} className="grid gap-1 border-b border-(--line) py-5 sm:grid-cols-[180px_1fr_1.3fr] sm:gap-8">
            <span className="text-[12.5px] font-medium uppercase tracking-[0.06em] text-(--mute) sm:pt-[3px]">{q}</span>
            <span className="text-[16px] text-(--mute)">
              <span className="sm:hidden">Typical: </span>
              {them}
            </span>
            <span className="text-[16px] text-(--ink)">
              <span className="sm:hidden">Cipher: </span>
              {us}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-10">
        <Btn href="/traders">Follow traders today</Btn>
      </div>
    </Light>
  );
}

/* ── 9. fees, read from the code that charges them ─────────────────────── */

function Fees() {
  const bands: [string, string][] = [
    ["Under $5", "$0.10"],
    ["$5 – $47.50", "2%"],
    ["$47.50 – $190", "$0.95"],
    ["$190 and up", "0.5%"],
    ["SOL, BTC, ETH from $1,000", "0.05%"],
  ];
  return (
    <Light id="fees">
      <Eyebrow>Fees</Eyebrow>
      <H2>One fee. Lower as you size up.</H2>
      <Body>Taken from the amount, so $500 spends $500 in total. Network costs are already inside the price.</Body>
      <div className="mt-12 border-t border-(--line)">
        {bands.map(([a, b]) => (
          <div key={a} className="flex items-baseline justify-between border-b border-(--line) py-5">
            <span className="text-[16px] text-(--ink)">{a}</span>
            <span className="mono text-[16px] text-(--ink)">{b}</span>
          </div>
        ))}
      </div>

      <div className="mt-20">
        <Eyebrow>Referrals</Eyebrow>
        <p className="mt-5 text-[clamp(26px,3vw,34px)] font-normal tracking-[-0.03em]">Bring a friend. You both win.</p>
        <div className="mt-10 grid grid-cols-2 gap-8 border-t border-(--line) pt-8 sm:max-w-[560px]">
          <div>
            <p className="text-[44px] font-light leading-none tracking-[-0.04em]">{pct(REFERRAL_DISCOUNT)}</p>
            <p className="mt-3 text-[12px] font-medium uppercase tracking-[0.06em] text-(--mute)">Off every fee, for them</p>
          </div>
          <div>
            <p className="text-[44px] font-light leading-none tracking-[-0.04em]">{pct(REFERRER_SHARE)}</p>
            <p className="mt-3 text-[12px] font-medium uppercase tracking-[0.06em] text-(--mute)">Of their fees, to you</p>
          </div>
        </div>
        <p className="mt-8 text-[13.5px] text-(--mute)">Your link is on your profile once you sign in.</p>
      </div>
    </Light>
  );
}

/* ── 10. questions ─────────────────────────────────────────────────────── */

function Faq() {
  const qa: [string, string][] = [
    ["Is cipher custodial?", "No. Your wallet belongs to you and cipher never holds your money. Resting orders wait in your own Jupiter vault until they fill or you cancel."],
    ["What can I trade?", "Any coin on Solana: brand-new launches still on their bonding curve, graduated coins, and established tokens like SOL, BONK and JUP."],
    ["What if my sentence is unclear?", "Cipher asks before it does anything. If something can't be done, it refuses and tells you why. It never guesses with your money."],
    ["Do stop losses work if I close the tab?", "Yes. Jupiter's trigger service holds them and fires them whether or not cipher is open. Each order needs at least $10."],
    ["Is copy trading live?", "Not yet. You can already follow traders and see their trades. Copying, ranked on what leaders made their followers, is next."],
    ["Does it work on my phone?", "Yes, in your phone's browser. Add it to your Home Screen and it opens like an app, with the same account as your desktop."],
    ["Can I try it without money?", "Yes. Open the terminal and trade with paper money before you ever sign in."],
  ];
  return (
    <Light id="faq">
      <Eyebrow>Questions</Eyebrow>
      <H2>Asked before you trade.</H2>
      <div className="mt-12 border-t border-(--line)">
        {qa.map(([q, a]) => (
          <details key={q} className="group border-b border-(--line)">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-[18px] tracking-[-0.01em] text-(--ink)">
              {q}
              <span className="text-[20px] font-light text-(--mute) transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="max-w-[680px] pb-7 text-[16px] leading-relaxed text-(--mute)">{a}</p>
          </details>
        ))}
      </div>
    </Light>
  );
}

/* ── 11. closing and footer ────────────────────────────────────────────── */

function Closing() {
  const links: [string, string][] = [
    ["Terminal", "/trade"],
    ["Discover", "/discover"],
    ["Beads", "/beads"],
    ["Traders", "/traders"],
    ["Order types", "#orders"],
    ["Fees", "#fees"],
    ["FAQ", "#faq"],
  ];
  return (
    <section className="home-frame">
      <Col>
        <div className={`${PAD} border-t border-(--line) pb-10 pt-28 sm:pt-36`}>
          <h2 className="max-w-[820px] text-[clamp(42px,6vw,84px)] font-light leading-[1.0] tracking-[-0.05em]">
            From thoughts to trade.
          </h2>
          <p className="mt-6 max-w-[520px] text-[17px] text-(--mute)">Open the terminal and try it with paper money. No sign-up.</p>
          <div className="mt-10 flex flex-wrap gap-2">
            <Btn href="/trade" solid>
              Launch terminal
            </Btn>
            <Btn href="/discover">Explore Discover</Btn>
          </div>
        </div>
        <div className="h-[180px] sm:h-[220px]">
          <DotField color="#9aa6c2" count={300} speed={0.6} />
        </div>
        <footer className={`${PAD} border-t border-(--line) py-12`}>
          <div className="flex flex-wrap items-baseline justify-between gap-8">
            <p className="text-[20px] font-extrabold tracking-[-0.03em]">Cipher</p>
            <nav className="flex flex-wrap gap-x-6 gap-y-3">
              {links.map(([t, h]) => (
                <Link key={t} href={h} className="text-[12.5px] font-medium uppercase tracking-[0.06em] text-(--mute) hover:text-(--ink)">
                  {t}
                </Link>
              ))}
            </nav>
          </div>
          <p className="mt-10 text-[12.5px] text-(--mute)">
            © 2026 Cipher. Trading is risky; memecoins can go to zero. Nothing here is financial advice.
          </p>
        </footer>
      </Col>
    </section>
  );
}
