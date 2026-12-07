/**
 * Who gets a real swap's fee: cipher or Jupiter.
 *
 * With cipher's referral account on the order (referralApplied), the whole fee
 * is cipher's referral fee and Jupiter keeps a fifth of it, with no platform
 * fee of its own on top (developers.jup.ag, Swap V2 Order & Execute: "Jupiter
 * takes 20% of your integrator fee"). Without it, the fee is Jupiter's default
 * and cipher earns nothing on that trade.
 *
 * The old split assumed Jupiter's share was a flat 10 bps and booked the rest
 * to cipher, which over-counted cipher's earnings on every referral trade.
 */
export const JUPITER_SHARE = 0.2;

export function feeSplit(feeUsd: number, referralApplied: boolean): { cipher: number; jupiter: number } {
  if (!(feeUsd > 0)) return { cipher: 0, jupiter: 0 };
  return referralApplied
    ? { cipher: feeUsd * (1 - JUPITER_SHARE), jupiter: feeUsd * JUPITER_SHARE }
    : { cipher: 0, jupiter: feeUsd };
}
