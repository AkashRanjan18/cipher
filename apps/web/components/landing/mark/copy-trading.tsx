import Link from "next/link";

/**
 * Copy trading, in one screen (2 Jan 2027): replaces the social showcase,
 * the trust section and the copy table, which together ran three screens.
 * The nav's "Copy trading" lands here, so it keeps the id "social".
 * Copying itself is not live yet and the words say so.
 */
const POINTS: [string, string][] = [
  ["Ranked on results delivered", "Leaders are ranked on the realised profit of the traders who copy them, a figure no one can fake."],
  ["Every trade, with its reasoning", "The public feed shows each trade beside the order text that placed it."],
  ["You set the limits", "Choose how much each copied trade spends and the loss at which copying stops."],
];

const TABLE: [string, string, string][] = [
  ["Leaders ranked on", "Their own profit", "Their copiers\u2019 profit"],
  ["Your copy fills", "After the leader", "In the same swap, at the same price"],
  ["Leader fee", "Varies", "10% of profit, above your high-water mark"],
];

export function CopyTrading() {
  return (
    <section id="social" className="home-frame scroll-mt-12">
      <div className="mx-auto grid max-w-[1280px] gap-12 border-t border-(--line) px-6 py-14 sm:px-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 lg:py-20">
        <div>
          <p className="text-[12.5px] font-medium uppercase tracking-[0.16em] text-[#9cc2ff]">Copy trading</p>
          <h2 className="mt-4 text-balance text-[clamp(30px,3.4vw,48px)] font-normal leading-[1.05] tracking-[-0.035em]">
            Follow traders who make their followers money.
          </h2>
          <div className="mt-8 space-y-5">
            {POINTS.map(([a, b]) => (
              <div key={a}>
                <p className="text-[17px] font-medium">{a}</p>
                <p className="mt-1 max-w-[460px] text-[15px] leading-[1.55] text-(--soft)">{b}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 text-[15px] text-(--soft)">
            Copy execution launches soon.{" "}
            <Link href="/traders" className="font-medium text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">
              Browse traders
            </Link>
          </p>
        </div>
        <table className="w-full self-center text-left text-[15.5px]">
          <thead>
            <tr className="text-[14px] text-(--soft)">
              <th className="w-[30%] pb-3 font-normal" />
              <th className="w-[28%] pb-3 pr-4 font-normal">Typical platforms</th>
              <th className="pb-3 font-medium text-white">Cipher</th>
            </tr>
          </thead>
          <tbody>
            {TABLE.map(([q, them, us]) => (
              <tr key={q} className="border-t border-(--line) align-top">
                <td className="py-4 pr-4 text-(--soft)">{q}</td>
                <td className="py-4 pr-4 text-(--soft)">{them}</td>
                <td className="py-4">{us}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
