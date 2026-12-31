import Image from "next/image";
import Link from "next/link";

/**
 * SOCIAL TRADING on the homepage (29 Dec 2026, the user's ask): profiles,
 * posts and copy trading, which shipped after this page was
 * designed. The nav's "Social trading" lands here.
 *
 * Every line is something the site does today, except copying itself,
 * which says "coming soon" because the copy sheet records a plan and places
 * no orders yet (components/people/bits.tsx). The picture is a demo trader,
 * and says so: the live board has no leaders yet.
 *
 * No other product's name on this page (the user, 29 Dec 2026): it says
 * what cipher does, not what it resembles.
 */
const POINTS: [string, string][] = [
  ["A page for every trader", "Their wins, losses and notes as posts, with followers, following and their record on top."],
  ["Every trade with its sentence", "The feed shows each public trade next to the words that placed it, so you read why, not only what."],
  ["Ranked on what they made you", "Leaders rank on the profit of the people copying them, not their own, which nobody can fake."],
  ["Copy with two choices", "How much each copied trade spends, and the loss at which copying stops. Copied trades are coming soon."],
  ["The best accounts get paid", "10% of Cipher's revenue goes to its best accounts, judged on their trades and on their posts and the engagement they earn."],
];

export function Social() {
  return (
    <section id="social" className="home-frame scroll-mt-12">
      <div className="mx-auto max-w-[1280px] border-t border-(--line) px-6 py-20 sm:px-10 lg:py-32">
        <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <div>
            <h2 className="text-balance text-[clamp(32px,3.9vw,54px)] font-normal leading-[1.04] tracking-[-0.035em]">
              Follow traders. Read why. Copy them.
            </h2>
            <div className="mt-10 border-t border-(--line)">
              {POINTS.map(([a, b]) => (
                <div key={a} className="border-b border-(--line) py-5">
                  <p className="text-[18px] font-medium tracking-[-0.01em]">{a}</p>
                  <p className="mt-1.5 text-[15.5px] leading-[1.55] text-(--soft)">{b}</p>
                </div>
              ))}
            </div>
            <div className="mt-8 flex flex-wrap gap-2.5">
              <Link
                href="/traders"
                className="inline-flex h-11 items-center rounded-full bg-[#f8f9fc] px-5 text-[15.5px] font-[450] text-[#121317] transition-colors hover:bg-white"
              >
                Explore traders
              </Link>
              <a href="#copy" className="m-glass inline-flex h-11 items-center rounded-full px-5 text-[15.5px] font-[450] text-[#f8f9fc]">
                How copying works
              </a>
            </div>
          </div>
          <figure className="self-start">
            <Link href="/traders" aria-label="Open Leaders" className="m-shot relative block aspect-[2200/1840] overflow-hidden rounded-lg border border-(--n-line) sm:rounded-2xl">
              <Image
                src="/landing/social-profile.jpg"
                alt="A Cipher trader profile: posts, followers, profit and backers"
                fill
                sizes="(min-width: 1360px) 700px, 94vw"
                className="object-cover"
              />
            </Link>
            <figcaption className="mt-3 text-[13.5px] text-(--soft)">A profile, shown with demo traders.</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
