import type { FeedEvent } from "./launches.ts";
import { decodeCurve, type CurveState } from "./curve.ts";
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
  onCurve(curve: string, data: Uint8Array, slot: number): void {
    const mint = this.mintOfCurve.get(curve);
    if (!mint) return;
    const s = decodeCurve(data);
    if (!s) return;
    const prev = this.byMint.get(mint);
    /* Never let an older slot overwrite a newer one. */
    if (prev && slot < prev.slot) return;
    this.byMint.set(mint, { ...s, mint, slot, at: Date.now(), updates: (prev?.updates ?? 0) + 1 });
    if (s.complete) this.drop(mint, false);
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
