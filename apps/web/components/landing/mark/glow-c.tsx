import "./glow-c.css";
import { GlowGL } from "./glow-gl";

/**
 * The glowing C behind the first screen (21 Dec 2026): the user's final
 * design, "E · Glowing C (Prussian blue)", with the three changes they asked
 * for.
 *
 *   1. THE REAL MARK. The design drew one long arc and one big dot. This is
 *      the logo's own shape — two dashes and two dots (components/brand/
 *      logo.tsx) — fitted to the design's circle: centre 720,440, radius 320
 *      in a 1440x900 frame.
 *   2. SOFTER, AND LIT LIKE DEEPMIND'S RING. The design's white band was too
 *      hot to look at. DeepMind's ring is a WebGL shader, not CSS, so this
 *      rebuilds its look rather than its code: a thin crisp line of light, a
 *      tight glow, a wide faint haze, and light pooling inside the lower half.
 *   3. UNEVEN. The design's highlight slid round at one constant speed. Here
 *      the glow's edge swells and settles on irregular beats, each layer on
 *      its own period, so it never lines up and never looks mechanical.
 *
 * Decoration only: hidden from screen readers and from the pointer.
 */

/* Both dashes and both dots as one path, so every glow layer draws the whole
   mark. A zero-length segment with a round cap is a dot — the logo's trick. */
/* The two dashes, and the two dots, apart: in the DeepMind look the dashes
   are a thin line of light, and a thin line would shrink the dots to specks,
   so the dots get their own width. A zero-length segment with a round cap is
   a dot — the logo's trick. */
const ARCS =
  "M 427.7 309.8 A 320 320 0 0 1 970.8 241.2 " +
  "M 403.1 484.5 A 320 320 0 0 0 906.3 700.2";
const DOTS = "M 403.1 395.5 h .01 M 970.8 638.8 h .01";
const C = `${ARCS} ${DOTS}`;

export function GlowC() {
  return (
    <div className="glowc" aria-hidden="true">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="glowc-svg">
        <defs>
          {/* Blurs in the frame's own units, so they scale with the mark. */}
          {[56, 24, 12, 6, 2].map((d) => (
            <filter key={d} id={`gc${d}`} filterUnits="userSpaceOnUse" x="-400" y="-400" width="2240" height="1700">
              <feGaussianBlur stdDeviation={d} />
            </filter>
          ))}
          <radialGradient id="gcinner" cx="50%" cy="52%" r="50%">
            <stop offset="0" stopColor="#020611" stopOpacity="0.85" />
            <stop offset="0.65" stopColor="#04102e" stopOpacity="0.5" />
            <stop offset="1" stopColor="#04102e" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Darkens the middle so the headline reads over the glow. */}
        <circle cx="720" cy="440" r="270" fill="url(#gcinner)" />

        {/* Only the thin line of the C and its two dots (the user, 31 Dec
            2026): no bloom, haze, glow, pool or travelling highlight. */}
        {/* 0.88 of the design's circle, about its centre. */}
        <g fill="none" strokeLinecap="round" transform="translate(720 440) scale(0.88) translate(-720 -440)">
          <path d={ARCS} className="gc-line" stroke="#7fa6ff" />
          <path d={DOTS} className="gc-dot" stroke="#7fa6ff" />
        </g>
      </svg>
      {/* The WebGL version draws over this SVG and hides it once running. */}
      <GlowGL />
    </div>
  );
}
