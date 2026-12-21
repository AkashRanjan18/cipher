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

/* One dash's light. Each dash is lit on its own and the two are added:
   taking the nearest of both instead drew a hard line where the nearest
   switched from the thin far dash to the thick near one. */
vec3 dash(vec2 p, int from, float s) {
  float dmin = 1e9, f = 0.0, dy = 0.0;
  for (int i = 0; i < 23; i++) {
    vec3 a = uPts[from + i], b = uPts[from + i + 1];
    vec2 ab = b.xy - a.xy, ap = p - a.xy;
    float h = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 q = a.xy + ab * h;
    float d = length(p - q);
    if (d < dmin) { dmin = d; f = mix(a.z, b.z, h); dy = q.y - p.y; }
  }
  float ws = mix(0.85, 1.8, f);
  float core = exp(-pow(dmin / (1.7 * s * mix(0.9, 1.3, f)), 2.0));
  float g1 = exp(-dmin / (9.0 * s * ws));
  float g2 = exp(-dmin / (40.0 * s * ws));
  /* the near edge throws light up into the ring, as DeepMind's does */
  float spill = f * f * smoothstep(-30.0 * s, 60.0 * s, dy) * exp(-dmin / (140.0 * s));
  return vec3(0.23, 0.36, 0.95) * g2 * 0.6
       + vec3(0.55, 0.68, 1.0) * (g1 * 0.6 + spill * 0.4)
       + vec3(1.0) * core * 0.95;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float s = uS;
  vec3 col = dash(p, 0, s) + dash(p, 24, s);

  float dd = min(length(p - uDots[0].xy), length(p - uDots[1].xy));
  col += vec3(0.55, 0.68, 1.0) * exp(-dd / (22.0 * s)) * 0.5 + vec3(1.0) * exp(-pow(dd / (11.0 * s), 2.0)) * 0.9;

  vec2 pc = (p - (uC + vec2(0.0, 210.0 * s))) / vec2(330.0 * s, 120.0 * s);
  col += vec3(0.23, 0.36, 0.95) * exp(-dot(pc, pc)) * (0.16 + 0.05 * sin(uT * 0.53) + 0.03 * sin(uT * 1.31));

  /* The hero's navy, painted here because the canvas cannot blend onto the
     page behind it: mark.css .m-hero's stops, #1e263d to #020309. */
  vec2 g = (p - vec2(0.5 * uRes.x, 0.52 * uRes.y)) / (vec2(0.7, 0.75) * uRes);
  float r = length(g) * 1.414;
  vec3 bg = r < 0.32 ? mix(vec3(0.118, 0.149, 0.239), vec3(0.075, 0.118, 0.212), r / 0.32)
          : r < 0.62 ? mix(vec3(0.075, 0.118, 0.212), vec3(0.047, 0.071, 0.145), (r - 0.32) / 0.30)
          : mix(vec3(0.047, 0.071, 0.145), vec3(0.008, 0.012, 0.035), clamp((r - 0.62) / 0.38, 0.0, 1.0));

  o = vec4(bg + (1.0 - exp(-col * 1.15)), 1.0);
}`;

/* The C on its circle, in degrees, y pointing down — fitted from logo.tsx's
   geometry onto glow-c.tsx's circle (centre 720,440, radius 320). */
const ARCS: [number, number][] = [
  [-131, -47],
  [79.7, 163.6],
];
const DOTS = [-163.6, 46.8];
const N = 24;

export function GlowGL() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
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
    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      W = host.clientWidth;
      H = host.clientHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);

    /* Where the 1440x900 design frame sits: covering the hero on a wide
       screen, and wider than the screen on a phone so the C stays round the
       words — the same rules as glow-c.css. */
    const frame = () => {
      if (W < 768) {
        const k = H <= 700 ? 2.62 : 2.28;
        return { s: (k * W) / 1440, cx: W / 2, cy: H * (H <= 700 ? 0.45 : 0.47) - 10 * ((k * W) / 1440) };
      }
      const s = Math.max(W / 1440, H / 900);
      return { s, cx: W / 2, cy: H / 2 - 10 * s };
    };

    /* A point on the ring at angle `deg`, tilted and bent for time t. */
    const place = (deg: number, t: number, fr: { s: number; cx: number; cy: number }) => {
      const th = (deg * Math.PI) / 180;
      const r = 1 + 0.035 * Math.sin(2 * th + t * 0.41) + 0.02 * Math.sin(3 * th - t * 0.67 + 1.1);
      let x = r * Math.cos(th), y = r * Math.sin(th), z = 0;
      const rz = 0.05 * Math.sin(t * 0.23 + 2.0);
      [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
      const ax = 0.3 + 0.12 * Math.sin(t * 0.37) + 0.06 * Math.sin(t * 0.91 + 1.3);
      [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
      const ay = 0.1 * Math.sin(t * 0.29 + 0.5) + 0.05 * Math.sin(t * 0.73);
      [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
      const k = 3.2 / (3.2 - z);
      const R = 320 * fr.s * dpr;
      return [fr.cx * dpr + x * k * R, fr.cy * dpr + y * k * R, Math.min(1, Math.max(0, z / 0.9 + 0.5))];
    };

    let raf = 0, on = true, shown = false;
    const t0 = performance.now();
    const draw = (now: number) => {
      raf = 0;
      if (!on) return;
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
      raf = requestAnimationFrame(draw);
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
