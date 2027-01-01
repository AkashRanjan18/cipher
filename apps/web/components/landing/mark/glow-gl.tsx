"use client";

import { useEffect, useRef } from "react";

/**
 * The glowing C, lit like a hoop of light (21 Dec 2026).
 *
 * The user asked for DeepMind's homepage animation exactly. That one is
 * Google's own WebGL program, so it is not copied or loaded here; this is
 * cipher's own shader written to the same behaviour, observed frame by frame:
 *
 *   - the mark is a ring in 3D, slowly tilting and changing shape, so the
 *     motion never repeats on a beat (the periods below share no factor);
 *   - the far edge (top) is a thin bright line, the near edge (bottom) is
 *     thicker and spills light downward into the ring;
 *   - a soft pool of light sits inside the lower half and breathes.
 *
 * The ring is cipher's C: the logo's two dashes and two dots (logo.tsx),
 * placed on the same circle as glow-c.tsx's SVG. The SVG stays underneath as
 * the fallback: it shows when WebGL2 is missing, fails, or the person has
 * asked for reduced motion; once this draws, `data-gl="on"` hides it.
 *
 * Cost: one full-screen pass, 46 line segments per pixel. It stops while the
 * hero is off screen or the tab is hidden.
 *
 * 4K BACKGROUND (29 and 31 Dec 2026: the user wants the navy behind the C to
 * look like a 4K image, and the C itself to be only its thin line):
 *   - the canvas draws at up to 4K's pixel count (3840x2160) whatever the
 *     screen, so the gradient is smooth and the line edge crisp; if a frame
 *     takes too long it steps down, so a weak GPU never stutters;
 *   - the colour is dithered below one 8-bit step, which removes the rings
 *     a smooth gradient shows on large screens;
 *   - the C is a thin line with no glow, haze or pool of light round it.
 */

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec3 uPts[48];
uniform vec3 uDots[2];
uniform float uS;
uniform vec2 uC;
uniform float uT;
uniform vec2 uRes;
out vec4 o;

/* One dash: the thin line of light and nothing round it (the user, 31 Dec
   2026: "I just want that glowing part, the line ... I don't want brightness
   around it"). Until then each dash also threw a tight glow, a wide haze and
   light spilling into the ring; all three are gone.

   The line is a band a few pixels wide, white along its middle and blue at
   its edges, with a one-pixel soft edge so it stays smooth at any size.
   Each dash is drawn on its own and the two are added. */
vec3 dash(vec2 p, int from, float s) {
  float dmin = 1e9, f = 0.0;
  for (int i = 0; i < 23; i++) {
    vec3 a = uPts[from + i], b = uPts[from + i + 1];
    vec2 ab = b.xy - a.xy, ap = p - a.xy;
    float h = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    float d = length(p - (a.xy + ab * h));
    if (d < dmin) { dmin = d; f = mix(a.z, b.z, h); }
  }
  /* Half-width in pixels: thinner at the far edge, a little fuller near. */
  float w = 1.6 * s * mix(0.85, 1.25, f);
  float band = 1.0 - smoothstep(w - 0.75, w + 0.75, dmin);
  float mid = 1.0 - smoothstep(0.0, w, dmin);
  /* Brighter blue (31 Dec 2026): a vivid blue edge, pale blue middle. */
  return band * mix(vec3(0.30, 0.52, 1.0), vec3(0.78, 0.87, 1.0), mid);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float s = uS;
  vec3 col = dash(p, 0, s) + dash(p, 24, s);

  /* The two dots: solid discs of the same light, no halo. */
  float dd = min(length(p - uDots[0].xy), length(p - uDots[1].xy));
  float r0 = 9.0 * s;
  col += (1.0 - smoothstep(r0 - 0.75, r0 + 0.75, dd)) * mix(vec3(0.30, 0.52, 1.0), vec3(0.78, 0.87, 1.0), 1.0 - smoothstep(0.0, r0, dd));

  /* The hero's navy, painted here because the canvas cannot blend onto the
     page behind it: mark.css .m-hero's stops, #1e263d to #020309. */
  vec2 g = (p - vec2(0.5 * uRes.x, 0.52 * uRes.y)) / (vec2(0.7, 0.75) * uRes);
  float r = length(g) * 1.414;
  vec3 bg = r < 0.32 ? mix(vec3(0.118, 0.149, 0.239), vec3(0.075, 0.118, 0.212), r / 0.32)
          : r < 0.62 ? mix(vec3(0.075, 0.118, 0.212), vec3(0.047, 0.071, 0.145), (r - 0.32) / 0.30)
          : mix(vec3(0.047, 0.071, 0.145), vec3(0.008, 0.012, 0.035), clamp((r - 0.62) / 0.38, 0.0, 1.0));

  /* Dither under one 8-bit step: a smooth gradient on a big screen
     otherwise shows as visible rings of colour. */
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o = vec4(mix(bg, min(col, vec3(1.0)), clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0)) + (n - 0.5) / 255.0, 1.0);
}`;

/* The C on its circle, in degrees, y pointing down — fitted from logo.tsx's
   geometry onto glow-c.tsx's circle (centre 720,440, radius 320). */
/* Laid out from the dots (31 Dec 2026, the user): the left dot sits exactly
   midway in its gap, 16 degrees to the top arm and 16 to the bottom one; the
   bottom arm also stops 16 short of the right dot; and both arms are the
   same length, 117.6 degrees. What is left over is the opening on the right.
   The whole C is turned 8.4 degrees to the left so the right dot sits
   straight below the end of the top arm: mirror angles, -38.4 and 38.4. */
/* 2 Jan 2027, the user: the gaps between the dots and the arms were too
   wide. Each gap is now 6 degrees (16, then 10, then 6 at the user's word
   "even closer"); the arms grow to 132.6 degrees each to take up the space,
   so every rule above still holds. */
const ARCS: [number, number][] = [
  [-171.0, -38.4],
  [44.4, 177.0],
];
const DOTS = [-177.0, 38.4];
const N = 24;

/* STILL (31 Dec 2026, the user: "for a while stop moving C and let's make it
   static"). The C is drawn flat and face-on, once, and again only when the
   window changes size: no tilt, no bend, no frame loop. With one frame to
   draw there is no speed to protect, so it always renders at full 4K.
   Set to false to bring the motion back exactly as it was. */
const STILL = true;

export function GlowGL() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) return;

    const shader = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    };
    const vs = shader(gl.VERTEX_SHADER, VERT);
    const fs = shader(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uPts = u("uPts"), uDots = u("uDots"), uS = u("uS"), uC = u("uC"), uT = u("uT"), uRes = u("uRes");
    const pts = new Float32Array(48 * 3);
    const dots = new Float32Array(6);

    let W = 0, H = 0, dpr = 1;
    /* Steps down from 4K when the GPU cannot keep up: 1 is full quality. */
    let quality = 1;
    const FOURK = 3840 * 2160;
    const size = () => {
      W = host.clientWidth;
      H = host.clientHeight;
      const want = Math.max(window.devicePixelRatio || 1, Math.sqrt(FOURK / Math.max(1, W * H)));
      dpr = Math.max(1, Math.min(want, 3) * quality);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    size();
    const ro = new ResizeObserver(() => {
      size();
      if (STILL) run();
    });
    ro.observe(host);

    /* Where the 1440x900 design frame sits: covering the hero on a wide
       screen, and wider than the screen on a phone so the C stays round the
       words — the same rules as glow-c.css. */
    /* The coin strip along the foot of the first screen (31 Dec 2026) and
       the nav at its top: the ring is centred between them and kept small
       enough to clear both. */
    const STRIP = 76, NAV = 72;
    const frame = () => {
      const h = H - STRIP;
      if (W < 768) {
        /* /0.88 undoes the desktop's smaller C on a phone, where the words
           already fill the ring and a smaller one would cut through them. */
        const k = (h <= 700 ? 2.62 : 2.28) / 0.88;
        return { s: (k * W) / 1440, cx: W / 2, cy: h * (h <= 700 ? 0.45 : 0.47) - 10 * ((k * W) / 1440) };
      }
      /* The ring may reach up beside the nav's lower edge (its links sit
         higher, round 32px), never down under the strip. */
      const top = NAV - 24;
      const fit = (h - top - 16) / (2 * 281.6);
      const s = Math.min(Math.max(W / 1440, h / 900), fit);
      return { s, cx: W / 2, cy: (top + h) / 2 - 8 };
    };

    /* A point on the ring at angle `deg`, tilted and bent for time t. */
    const place = (deg: number, t: number, fr: { s: number; cx: number; cy: number }) => {
      const th = (deg * Math.PI) / 180;
      if (STILL) {
        /* Flat and face-on: a tilt draws the far side of the ring smaller,
           which made the gaps either side of a dot look unequal. The ring is
           kept clear of the nav and the strip by frame(), not by a tilt. */
        const R0 = 281.6 * fr.s * dpr;
        return [fr.cx * dpr + Math.cos(th) * R0, fr.cy * dpr + Math.sin(th) * R0, 0.5];
      }
      const r = 1 + 0.035 * Math.sin(2 * th + t * 0.41) + 0.02 * Math.sin(3 * th - t * 0.67 + 1.1);
      let x = r * Math.cos(th), y = r * Math.sin(th), z = 0;
      const rz = 0.05 * Math.sin(t * 0.23 + 2.0);
      [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
      const ax = 0.3 + 0.12 * Math.sin(t * 0.37) + 0.06 * Math.sin(t * 0.91 + 1.3);
      [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
      const ay = 0.1 * Math.sin(t * 0.29 + 0.5) + 0.05 * Math.sin(t * 0.73);
      [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
      const k = 3.2 / (3.2 - z);
      /* 282, not the design's 320: made a fifth smaller, then a tenth bigger
         again (31 Dec 2026), so 0.88 of the design. */
      const R = 281.6 * fr.s * dpr;
      return [fr.cx * dpr + x * k * R, fr.cy * dpr + y * k * R, Math.min(1, Math.max(0, z / 0.9 + 0.5))];
    };

    let raf = 0, on = true, shown = false;
    const t0 = performance.now();
    let last = 0, spent = 0, frames = 0;
    const draw = (now: number) => {
      raf = 0;
      if (!on) return;
      /* Every 45 frames: slower than ~45 a second on average and it drops a
         step, down to a quarter of 4K's pixels. A gap over 250ms is the tab
         coming back, not a slow frame, and is not counted. */
      const gap = now - last;
      if (!STILL && last && gap < 250 && quality > 0.5) {
        spent += gap;
        if (++frames === 45) {
          if (spent / frames > 22) {
            quality = Math.max(0.5, quality - 0.25);
            size();
          }
          spent = 0;
          frames = 0;
        }
      }
      last = now;
      const t = (now - t0) / 1000;
      const fr = frame();
      let j = 0;
      for (const [a, b] of ARCS)
        for (let i = 0; i < N; i++) {
          const [px, py, pz] = place(a + ((b - a) * i) / (N - 1), t, fr);
          pts[j++] = px; pts[j++] = py; pts[j++] = pz;
        }
      DOTS.forEach((d, i) => {
        const [px, py, pz] = place(d, t, fr);
        dots[i * 3] = px; dots[i * 3 + 1] = py; dots[i * 3 + 2] = pz;
      });
      gl.uniform3fv(uPts, pts);
      gl.uniform3fv(uDots, dots);
      gl.uniform1f(uS, fr.s * dpr);
      gl.uniform2f(uC, fr.cx * dpr, fr.cy * dpr);
      gl.uniform1f(uT, t);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!shown) {
        shown = true;
        host.dataset.gl = "on";
      }
      if (!STILL) raf = requestAnimationFrame(draw);
    };
    const run = () => {
      if (on && !raf) raf = requestAnimationFrame(draw);
    };

    let visible = true;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      on = visible && !document.hidden;
      run();
    });
    io.observe(host);
    const onVis = () => {
      on = visible && !document.hidden;
      run();
    };
    document.addEventListener("visibilitychange", onVis);
    canvas.addEventListener("webglcontextlost", () => {
      on = false;
      delete host.dataset.gl;
    });
    run();

    return () => {
      on = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      delete host.dataset.gl;
    };
  }, []);

  return <canvas ref={ref} className="glowc-gl" aria-hidden="true" />;
}
