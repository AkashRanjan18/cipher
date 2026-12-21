import "./glow-c.css";

/**
 * The glowing C behind the first screen (21 Dec 2026): the user's final
 * design, "E · Glowing C (Prussian blue)", with the three changes they asked
 * for.
 *
 *   1. THE REAL MARK. The design drew one long arc and one big dot. This is
 *      the logo's own shape — two dashes and two dots (components/brand/
 *      logo.tsx) — fitted to the design's circle: centre 720,440, radius 320
 *      in a 1440x900 frame.
 *   2. SOFTER. The design's white band was too hot to look at. Light now
 *      comes from a thin, crisp core with a gentle haze round it, the way
 *      Google DeepMind's ring does it, every layer at about half its old
 *      strength.
 *   3. UNEVEN. The design's highlight slid round at one constant speed. Here
 *      the glow's edge swells and settles on irregular beats, each layer on
 *      its own period, so it never lines up and never looks mechanical.
 *
 * Decoration only: hidden from screen readers and from the pointer.
 */

/* Both dashes and both dots as one path, so every glow layer draws the whole
   mark. A zero-length segment with a round cap is a dot — the logo's trick. */
const C =
  "M 510.5 198.4 A 320 320 0 0 1 938.2 206.3 " +
  "M 413.3 530.4 A 320 320 0 0 0 777 754.6 " +
  "M 413.3 349.9 h .01 M 938.2 672.2 h .01";

export function GlowC() {
  return (
    <div className="glowc" aria-hidden="true">
      <div className="glowc-sky" />
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="glowc-svg">
        <defs>
          {/* Blurs in the frame's own units, so they scale with the mark. */}
          {[56, 24, 12, 6, 2].map((d) => (
            <filter key={d} id={`gc${d}`} filterUnits="userSpaceOnUse" x="-400" y="-400" width="2240" height="1700">
              <feGaussianBlur stdDeviation={d} />
            </filter>
          ))}
          <linearGradient id="gcfade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#dcebff" />
            <stop offset="0.55" stopColor="#a9ccff" />
            <stop offset="1" stopColor="#6f9fff" />
          </linearGradient>
          <radialGradient id="gcinner" cx="50%" cy="52%" r="50%">
            <stop offset="0" stopColor="#020611" stopOpacity="0.85" />
            <stop offset="0.65" stopColor="#04102e" stopOpacity="0.5" />
            <stop offset="1" stopColor="#04102e" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Darkens the middle so the headline reads over the glow. */}
        <circle cx="720" cy="440" r="270" fill="url(#gcinner)" />

        <g fill="none" strokeLinecap="round">
          <path d={C} className="gc-bloom" stroke="#2b5fd9" filter="url(#gc56)" />
          <g className="gc-drift-a">
            <path d={C} className="gc-haze" stroke="#6fa4ff" filter="url(#gc24)" />
          </g>
          <path d={C} className="gc-body" stroke="url(#gcfade)" filter="url(#gc12)" />
          <g className="gc-drift-b">
            <path d={C} className="gc-rim" stroke="#dcebff" filter="url(#gc6)" />
          </g>
          <path d={C} className="gc-core" stroke="#f2f7ff" filter="url(#gc6)" />
          <path d={C} className="gc-line" stroke="#ffffff" filter="url(#gc2)" />
          <path d={C} className="gc-swell" pathLength={100} stroke="#ffffff" filter="url(#gc24)" />
        </g>
      </svg>
    </div>
  );
}
