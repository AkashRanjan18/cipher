import "./halo.css";

/**
 * The ring behind the first screen (21 Dec 2026). The user asked for Google
 * DeepMind's glowing circle, in the navy of the old terminal wallpaper.
 *
 * Theirs is a video. This is CSS only — three copies of one ellipse at
 * different thicknesses and blurs (core, glow, bloom) plus a soft pool of
 * light under it — so it costs no download and stays sharp at any size.
 *
 * How it moves, after theirs: it opens wide and soft, then closes into a sharp
 * ring; after that a brighter arc travels slowly round it. Anyone whose
 * device asks for reduced motion gets the closed ring, still.
 *
 * Decoration only: hidden from screen readers and from the pointer.
 */
export function Halo() {
  return (
    <div className="halo" aria-hidden="true">
      <div className="halo-pool" />
      <div className="halo-ring">
        {/* The blur sits on a wrapper: a filter runs before a mask, so on
            the band itself the ring's cut edge would stay sharp. */}
        <div className="halo-soft halo-bloom"><div className="halo-band" /></div>
        <div className="halo-soft halo-glow"><div className="halo-band" /></div>
        <div className="halo-soft halo-core"><div className="halo-band" /></div>
      </div>
    </div>
  );
}
