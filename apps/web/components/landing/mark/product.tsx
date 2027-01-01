"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * The product itself, large. It leans back as it enters and is upright by the
 * time it is read.
 *
 * Terminal, Discover and Beads are photographs of the live site, signed out,
 * so every price in them was real on the day: Discover and Beads on 20 Dec
 * 2026, the redesigned terminal retaken on 29 Dec 2026 at 4000px wide.
 *
 * Social and Copy (29 Dec 2026, the user's ask) are photographs of the
 * profile page with cipher's DEMO traders, because the live board has no
 * leaders yet. The demo badge is in the picture and the caption says so;
 * a profile of a made-up trader shown as real would be invented social
 * proof. Retake both from a real leader once there is one.
 */
const VIEWS = [
  { name: "Terminal", src: "/landing/terminal-2.jpg", href: "/trade", say: "Chart, order ticket, holders and the Sana prompt bar on one screen." },
  {
    name: "Social",
    src: "/landing/social.jpg",
    href: "/traders",
    say: "A profile for every trader: performance, positions and posts. Shown with demo traders.",
  },
  {
    name: "Copy trading",
    src: "/landing/copy.jpg",
    href: "/traders",
    say: "Set a size per trade and a loss limit. Shown with demo traders; copy execution launches soon.",
  },
  {
    name: "Discover",
    src: "/landing/discover-2.jpg",
    href: "/discover",
    say: "Trending, top gainers, majors and verified tokens, each with its live chart.",
  },
  { name: "Beads", src: "/landing/beads-2.jpg", href: "/beads", say: "Every new launch, from its first second to graduation." },
];

export function Product() {
  const [i, setI] = useState(0);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = frame.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let id = 0;
    const read = () => {
      id = 0;
      /* The wrapper's own position: the tilted child's would feed back. */
      const r = el.parentElement!.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (window.innerHeight - r.top) / (window.innerHeight * 0.75)));
      el.style.transform = `rotateX(${(1 - t) * 24}deg) scale(${0.93 + t * 0.07})`;
    };
    const on = () => {
      if (!id) id = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);

  const v = VIEWS[i];
  return (
    <section id="product" className="overflow-hidden px-5 pb-14 pt-4 sm:px-10 lg:pb-20">
      <div className="mx-auto max-w-[1080px]">
        {/* The tabs stay on the right whatever the caption says (2 Jan 2027,
            the user): the caption takes the room that is left and may wrap,
            and its two-line height is reserved so nothing jumps. */}
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          <div className="min-w-0 lg:flex-1">
            <h2 className="text-[clamp(30px,3.4vw,48px)] leading-[1.04] tracking-[-0.035em]">Built for active traders.</h2>
            <p className="mt-4 min-h-[3.2em] text-[16.5px] leading-[1.6] text-(--soft)">{v.say}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1" role="group" aria-label="Screens">
            {VIEWS.map((x, n) => (
              <button
                key={x.name}
                aria-pressed={n === i}
                onClick={() => setI(n)}
                className={`h-10 rounded-lg px-3.5 text-[14px] font-medium transition-colors ${n === i ? "bg-white/10 text-white" : "text-(--soft) hover:text-white"}`}
              >
                {x.name}
              </button>
            ))}
          </div>
        </div>
        <div className="m-stage" style={{ perspective: "1600px" }}>
          <div ref={frame} className="origin-top will-change-transform">
            <Link
              href={v.href}
              aria-label={`Open ${v.name}`}
              className="m-shot relative block aspect-[2000/1194] overflow-hidden rounded-lg border border-(--n-line) sm:rounded-2xl"
            >
              {VIEWS.map((x, n) => (
                <Image
                  key={x.src}
                  src={x.src}
                  alt={n === i ? `Cipher's ${x.name} screen` : ""}
                  fill
                  sizes="(min-width: 1360px) 1280px, 94vw"
                  className={`object-cover transition-opacity duration-500 ${n === i ? "opacity-100" : "opacity-0"}`}
                />
              ))}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
