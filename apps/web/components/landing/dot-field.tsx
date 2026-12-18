"use client";

import { useEffect, useRef } from "react";

/**
 * A band of dots drifting on a slow wave, drawn on a canvas.
 *
 * The homepage's only decoration, and it is decoration: it shows nothing and
 * claims nothing. It takes the idea of Hyperliquid's particle field (a quiet
 * moving texture behind the product instead of a video or a gradient blob)
 * and draws it in cipher's own blue.
 *
 * It costs nothing when nobody is looking: it animates only while on screen
 * (IntersectionObserver), requestAnimationFrame stops in hidden tabs, and
 * with reduced motion it draws one still frame.
 */
type Props = { color: string; count?: number; speed?: number; className?: string };

type Dot = { u: number; b: number; r: number; p: number };

export function DotField({ color, count = 320, speed = 1, className = "" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    /* Fixed per dot: where along the band (u), how far off its centre (b,
       roughly normal so most sit near the middle), size and phase. A seeded
       generator keeps the field identical on every visit. */
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const dots: Dot[] = Array.from({ length: count }, () => ({
      u: rnd(),
      b: (rnd() + rnd() + rnd() - 1.5) / 1.5,
      r: 0.6 + rnd() ** 2 * 2.6,
      p: rnd() * Math.PI * 2,
    }));

    let w = 0;
    let h = 0;
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      for (const d of dots) {
        const x = d.u * w + Math.sin(t * 0.6 + d.p) * 6;
        const wave = Math.sin(d.u * Math.PI * 2.2 + t) * h * 0.16;
        const spread = h * 0.24 * (0.7 + 0.3 * Math.sin(d.u * 7 + t * 0.7));
        const y = h * 0.52 + wave + d.b * spread;
        ctx.globalAlpha = Math.max(0.12, 1 - Math.abs(d.b)) * (0.55 + 0.45 * Math.sin(t * 1.3 + d.p));
        ctx.beginPath();
        ctx.arc(x, y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    size();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let on = false;
    const start = performance.now();
    const loop = (now: number) => {
      draw(((now - start) / 1000) * 0.35 * speed);
      if (on) raf = requestAnimationFrame(loop);
    };

    const ro = new ResizeObserver(() => {
      size();
      if (!on) draw(0);
    });
    ro.observe(canvas);

    const io = new IntersectionObserver(([e]) => {
      on = e.isIntersecting && !still;
      cancelAnimationFrame(raf);
      if (on) raf = requestAnimationFrame(loop);
      else draw(0);
    });
    io.observe(canvas);

    return () => {
      on = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [color, count, speed]);

  return <canvas ref={ref} aria-hidden className={`block h-full w-full ${className}`} />;
}
