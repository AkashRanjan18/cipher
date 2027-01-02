import type { FeedEvent } from "./launches.ts";
import { decodeCurve, curveFor, type CurveState } from "./curve.ts";
import type { Watcher } from "./helius.ts";

/**
 * Live prices for the New column: every token on the board has its curve
 * watched, and every change to the curve is a new price.
 *
 * Kept apart from board.ts on purpose. The board answers "what launched";
 * this answers "what is it worth right now". They fail differently: the
 * launch feed is PumpPortal, the prices are Helius, and either can be down
 * while the other is fine.
 */
export interface Price extends CurveState {
  mint: string;
  slot: number;
  /** When cipher received it, ms. */
  at: number;
  updates: number;
  /**
   * The trade this update is, read from the SOL in the curve moving: up is a
   * buy, down a sell. Only on updates with a known line before them — the
   * launch message's zero is a placeholder, not a balance.
   */
  trade?: { side: "buy" | "sell"; sol: number };
}

export class LivePrices {
  private byMint = new Map<string, Price>();
  private mintOfCurve = new Map<string, string>();
  private curveOfMint = new Map<string, string>();
  private readonly watcher: Watcher;
  constructor(watcher: Watcher) {
    this.watcher = watcher;
  }

  /** Feed every launch and graduation through here. */
  apply(e: FeedEvent): void {
    if (e.kind === "launch") {
      if (this.curveOfMint.has(e.mint)) return;
      this.curveOfMint.set(e.mint, e.curve);
      this.mintOfCurve.set(e.curve, e.mint);
      /* The launch message carries the opening price, so the token has a
         price from its first second, before Solana sends any update. */
      this.byMint.set(e.mint, {
        mint: e.mint, priceSol: e.priceSol, marketCapSol: e.marketCapSol, realSol: 0,
        complete: false, slot: 0, at: Date.now(), updates: 0,
      });
      this.watcher.watch(e.curve);
      return;
    }
    /* Graduated: the curve is closed and the price now lives in a pool. */
    this.drop(e.mint);
  }

  /** Feed every Helius update through here. */
  onCurve(curve: string, data: Uint8Array, slot: number): Price | null {
    const mint = this.mintOfCurve.get(curve);
    if (!mint) return null;
    const s = decodeCurve(data);
    if (!s) return null;
    const prev = this.byMint.get(mint);
    /* Never let an older slot overwrite a newer one. */
    if (prev && slot < prev.slot) return null;
    const next: Price = { ...s, mint, slot, at: Date.now(), updates: (prev?.updates ?? 0) + 1 };
    const known = prev && !(prev.updates === 0 && prev.slot === 0);
    const d = known ? s.realSol - prev.realSol : 0;
    /* A trade moves the curve's real and virtual SOL by the same amount, so
       their gap never changes. An update that changes it is not a trade —
       measured 2 Jan 2027, one read as a 453 SOL round trip on a curve
       holding 0.14 — and is not counted. */
    const gap = (c: CurveState) => (c.virtualSol ?? NaN) - c.realSol;
    const sameGap = known && Math.abs(gap(s) - gap(prev)) < 1e-6;
    if (d !== 0 && sameGap) next.trade = { side: d > 0 ? "buy" : "sell", sol: Math.abs(d) };
    this.byMint.set(mint, next);
    if (s.complete) this.drop(mint, false);
    return next;
  }

  /**
   * Follow a token that launched before cipher was listening, e.g. one a
   * person opened by pasting its mint. The curve's address comes from the
   * mint by formula, and one read gives it a price at once. False when there
   * is no live curve: not a Pump.fun token, or already graduated.
   */
  async track(mint: string, read: (account: string) => Promise<{ data: Uint8Array; slot: number } | null>): Promise<boolean> {
    if (this.curveOfMint.has(mint)) return true;
    const curve = curveFor(mint);
    const got = await read(curve);
    const s = got ? decodeCurve(got.data) : null;
    if (!got || !s || s.complete) return false;
    this.curveOfMint.set(mint, curve);
    this.mintOfCurve.set(curve, mint);
    this.byMint.set(mint, { ...s, mint, slot: got.slot, at: Date.now(), updates: 0 });
    this.watcher.watch(curve);
    return true;
  }

  /**
   * track() for many tokens in ONE read: every curve address is derived from
   * its mint, and Helius returns them all together. Returns the mints that are
   * live on a curve (including ones already followed).
   */
  async trackMany(mints: string[], read: (accounts: string[]) => Promise<({ data: Uint8Array; slot: number } | null)[]>): Promise<Set<string>> {
    const on = new Set(mints.filter((m) => this.curveOfMint.has(m)));
    const todo = mints.filter((m) => !on.has(m));
    if (todo.length === 0) return on;
    const curves = todo.map(curveFor);
    const got = await read(curves);
    todo.forEach((mint, i) => {
      const g = got[i];
      const s = g ? decodeCurve(g.data) : null;
      if (!g || !s || s.complete) return;
      this.curveOfMint.set(mint, curves[i]);
      this.mintOfCurve.set(curves[i], mint);
      this.byMint.set(mint, { ...s, mint, slot: g.slot, at: Date.now(), updates: 0 });
      this.watcher.watch(curves[i]);
      on.add(mint);
    });
    return on;
  }

  has(mint: string): boolean {
    return this.curveOfMint.has(mint);
  }

  /** Stop watching a token, e.g. when it falls off the board. */
  drop(mint: string, forget = true): void {
    const curve = this.curveOfMint.get(mint);
    if (!curve) return;
    this.watcher.unwatch(curve);
    this.curveOfMint.delete(mint);
    this.mintOfCurve.delete(curve);
    if (forget) this.byMint.delete(mint);
  }

  /**
   * Watch only these mints; let go of the rest. Called with the newest part
   * of the board, so watching follows what is on screen and the socket never
   * fills up with tokens nobody can see.
   */
  keep(mints: string[]): void {
    const wanted = new Set(mints);
    for (const mint of [...this.curveOfMint.keys()]) if (!wanted.has(mint)) this.drop(mint);
  }

  get(mint: string): Price | undefined {
    return this.byMint.get(mint);
  }

  all(): Price[] {
    return [...this.byMint.values()];
  }

  curves(): [string, string][] {
    return [...this.curveOfMint];
  }
}
