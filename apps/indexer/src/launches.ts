/**
 * What a PumpPortal message means, as cipher's own types.
 *
 * PURE ON PURPOSE: no socket, no clock, no state. Everything the feed says
 * about a token passes through here, so this is the file the tests pin down,
 * and a change in PumpPortal's format breaks a test rather than a screen.
 *
 * The fields were read off the live feed on 2 Dec 2026, because PumpPortal's
 * documentation does not list them.
 */

/** Every Pump.fun token is minted with this many, fixed. */
export const PUMP_SUPPLY = 1_000_000_000;

/** A token was just created on a launchpad's bonding curve. */
export interface Launch {
  kind: "launch";
  mint: string;
  name: string;
  symbol: string;
  /** Metadata JSON (image, socials). Fetched later, never trusted blindly. */
  uri: string;
  creator: string;
  /** The account holding the curve's reserves: what Part 2 subscribes to. */
  curve: string;
  /** Which launchpad: "pump" today; PumpPortal also names others. */
  venue: string;
  /** SOL the creator spent buying their own token in the same transaction. */
  creatorBuySol: number;
  /** Price in SOL per token, straight from the curve's reserves. */
  priceSol: number;
  marketCapSol: number;
  signature: string;
}

/** A token left its curve for a real pool (Pump.fun → PumpSwap). */
export interface Graduation {
  kind: "graduation";
  mint: string;
  /** Where it went: "pump-amm" is PumpSwap. */
  venue: string;
  signature: string;
}

export type FeedEvent = Launch | Graduation;

const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * One message in, one event or null out.
 *
 * NULL FOR ANYTHING NOT UNDERSTOOD, never a guess. The subscription
 * acknowledgements ("Successfully subscribed…") land here, and so would a
 * new message type or a renamed field. A token shown with a made-up price is
 * worse than a token not shown yet.
 */
export function parse(raw: unknown): FeedEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;

  if (m.txType === "create") {
    const vSol = m.vSolInBondingCurve, vTok = m.vTokensInBondingCurve;
    if (!str(m.mint) || !str(m.bondingCurveKey) || !num(vSol) || !num(vTok) || vTok <= 0) return null;
    /*
     * The price is the curve's own: SOL reserves over token reserves, the
     * formula Pump.fun itself prices every trade with. Checked against the
     * feed's marketCapSol on live launches (30.05 / 1,071,236,647 x 1e9 =
     * 28.05, as sent).
     */
    const priceSol = vSol / vTok;
    return {
      kind: "launch",
      mint: m.mint,
      name: str(m.name) ? m.name : "",
      symbol: str(m.symbol) ? m.symbol : "",
      uri: str(m.uri) ? m.uri : "",
      creator: str(m.traderPublicKey) ? m.traderPublicKey : "",
      curve: m.bondingCurveKey,
      venue: str(m.pool) ? m.pool : "pump",
      creatorBuySol: num(m.solAmount) ? m.solAmount : 0,
      priceSol,
      marketCapSol: num(m.marketCapSol) ? m.marketCapSol : priceSol * PUMP_SUPPLY,
      signature: str(m.signature) ? m.signature : "",
    };
  }

  if (m.txType === "migrate") {
    if (!str(m.mint)) return null;
    return {
      kind: "graduation",
      mint: m.mint,
      venue: str(m.pool) ? m.pool : "",
      signature: str(m.signature) ? m.signature : "",
    };
  }

  return null;
}
