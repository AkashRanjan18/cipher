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
  { name: "Terminal", src: "/landing/terminal-2.jpg", href: "/trade", say: "Chart, ticket, holders and Sana on one screen." },
  {
    name: "Social",
    src: "/landing/social.jpg",
    href: "/traders",
    say: "Every trader's page: their wins, losses and notes as posts. Shown with demo traders.",
  },
  {
    name: "Copy trading",
    src: "/landing/copy.jpg",
    href: "/traders",
    say: "Pick an amount per trade and a loss to stop at. Shown with demo traders; copied trades are coming soon.",
  },
  {
    name: "Discover",
    src: "/landing/discover.jpg",
    href: "/discover",
    say: "What is trending, what is major, what is verified.",
  },
  { name: "Beads", src: "/landing/beads.jpg", href: "/beads", say: "Every launch, from its first second to graduation." },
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
    <section id="product" className="overflow-hidden px-5 pb-24 pt-8 sm:px-10 lg:pb-32">
      <div className="mx-auto max-w-[1280px]">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <div>
            <h2 className="text-[clamp(32px,3.9vw,54px)] leading-[1.04] tracking-[-0.035em]">Built for people who trade.</h2>
            <p className="mt-4 text-[16.5px] text-(--soft)">{v.say}</p>
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Screens">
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
