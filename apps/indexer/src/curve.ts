/**
 * A Pump.fun bonding-curve account, read straight from the chain.
 *
 * The curve IS the market until a token graduates: every buy and sell
 * changes these numbers, so reading the account is reading the price, with
 * nobody in between. Layout checked against a live account on 2 Dec 2026:
 * real SOL + 30 virtual SOL equalled the virtual SOL to the lamport.
 *
 *   0   8 bytes  discriminator
 *   8   u64      virtual token reserves   (6 decimals)
 *   16  u64      virtual SOL reserves     (lamports)
 *   24  u64      real token reserves
 *   32  u64      real SOL reserves
 *   40  u64      token total supply
 *   48  bool     complete: the curve sold out and the token is graduating
 */
import { decode58, findPda } from "./address.ts";

export const CURVE_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

/** A token's curve address, from its mint alone. */
export function curveFor(mint: string): string {
  return findPda([Buffer.from("bonding-curve"), decode58(mint)], CURVE_PROGRAM);
}

export interface CurveState {
  /** SOL per whole token. */
  priceSol: number;
  /** Price x supply. Pump.fun supply is fixed at one billion. */
  marketCapSol: number;
  /** SOL actually paid in by buyers: how much money is in this token. */
  realSol: number;
  /** The curve's virtual SOL: real SOL plus the fixed amount it starts with. */
  virtualSol?: number;
  complete: boolean;
}

export function decodeCurve(data: Uint8Array): CurveState | null {
  if (data.length < 49) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u64 = (o: number) => Number(v.getBigUint64(o, true));
  const vTok = u64(8) / 1e6;
  const vSol = u64(16) / 1e9;
  const supply = u64(40) / 1e6;
  /* An account that decodes to nonsense is a different account, not a price. */
  if (!(vTok > 0) || !(vSol > 0) || !(supply > 0)) return null;
  const priceSol = vSol / vTok;
  return { priceSol, marketCapSol: priceSol * supply, realSol: u64(32) / 1e9, virtualSol: vSol, complete: data[48] === 1 };
}
