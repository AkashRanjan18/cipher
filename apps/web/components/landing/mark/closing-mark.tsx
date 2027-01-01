"use client";

import { useRef } from "react";
import { EnterButton } from "@/components/auth/enter-button";
import { Logo } from "@/components/brand/logo";

/**
 * The foot of the homepage (2 Jan 2027, the user): in the same space the
 * one-line "Start trading on Cipher" took, the words sit top left and the
 * drawn Cipher logo sits bottom centre. The logo rests dim, and the part of
 * it under the pointer lights up as the pointer moves from the C to the r.
 *
 * Two copies of the logo on top of each other: a dim one, and a bright one
 * shown only inside a soft circle that follows the pointer (a CSS mask fed
 * by one variable, so moving it costs no re-render).
 */
export function ClosingMark() {
  const box = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--x", `${e.clientX - r.left}px`);
    el.style.setProperty("--on", "1");
  };
  const leave = () => box.current?.style.setProperty("--on", "0");

  /* Tall and narrow (2 Jan 2027, the user): always the full height of the
     letters, and about one letter wide, so it lights the letter under the
     pointer and not its neighbours. */
  const mask = "radial-gradient(ellipse 46px 120px at var(--x, 50%) 50%, #000 0%, #000 45%, transparent 100%)";

  return (
    <div className="relative h-[112px]">
      <p className="absolute left-0 top-0 text-[clamp(18px,1.6vw,22px)] font-normal tracking-[-0.02em] text-white">Start trading on</p>
      <EnterButton
        className="absolute right-0 top-1/2 inline-flex h-11 -translate-y-1/2 items-center rounded-lg bg-(--blue) px-5 text-[14.5px] font-medium text-white transition-colors hover:bg-(--blue-deep)"
      >
        Launch terminal
      </EnterButton>
      <EnterButton label="Cipher: open your home page" className="absolute bottom-0 left-1/2 -translate-x-1/2">
        <div ref={box} onPointerMove={move} onPointerLeave={leave} className="relative">
          <Logo bold className="block h-[100px] w-auto text-white opacity-25" />
          <div
            aria-hidden
            className="absolute inset-0 transition-opacity duration-300"
            style={{ opacity: "var(--on, 0)", WebkitMaskImage: mask, maskImage: mask }}
          >
            <Logo bold className="block h-[100px] w-auto text-white" />
          </div>
        </div>
      </EnterButton>
    </div>
  );
}
