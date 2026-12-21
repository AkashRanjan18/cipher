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
  "M 510.5 198.4 A 320 320 0 0 1 938.2 206.3 " +
  "M 413.3 530.4 A 320 320 0 0 0 777 754.6";
const DOTS = "M 413.3 349.9 h .01 M 938.2 672.2 h .01";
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

        {/* Light pooling inside the lower half, as under DeepMind's ring. */}
        <ellipse cx="720" cy="660" rx="300" ry="120" className="gc-floor" fill="#5f84ff" filter="url(#gc56)" />

        <g fill="none" strokeLinecap="round">
          <path d={C} className="gc-bloom" stroke="#2b5fd9" filter="url(#gc56)" />
          <g className="gc-drift-a">
            <path d={C} className="gc-haze" stroke="#6f9dff" filter="url(#gc24)" />
          </g>
          <g className="gc-drift-b">
            <path d={ARCS} className="gc-glow" stroke="#bcd4ff" filter="url(#gc12)" />
          </g>
          <path d={ARCS} className="gc-rim" stroke="#e4eeff" filter="url(#gc6)" />
          <path d={ARCS} className="gc-line" stroke="#ffffff" filter="url(#gc2)" />
          <path d={DOTS} className="gc-dot-glow" stroke="#bcd4ff" filter="url(#gc12)" />
          <path d={DOTS} className="gc-dot" stroke="#f4f8ff" filter="url(#gc6)" />
          <path d={ARCS} className="gc-swell" pathLength={100} stroke="#ffffff" filter="url(#gc12)" />
        </g>
      </svg>
      {/* The WebGL version draws over this SVG and hides it once running. */}
      <GlowGL />
    </div>
  );
}
