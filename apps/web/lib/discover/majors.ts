import { SOLANA_MARKETS } from "../chain/markets.ts";

/**
 * Discover's Major list: the coins cipher already lists by name, plus the
 * blue chips fomo shows under "Lowest fees on blue chip tokens" that have a
 * real Solana market.
 *
 * EVERY MINT BELOW WAS RESOLVED, NOT TYPED (18 Dec 2026): searched on
 * Jupiter, and kept only if Jupiter VERIFIES that mint. A symbol is not an
 * identity on Solana; anyone can mint a coin called LDO.
 *
 * Left out, and why:
 *   PENDLE, SAND, EIGEN, COMP, YFI, CVX, SYRUP, AZTEC, 1INCH
 *       no Solana market at all. fomo shows them from other chains.
 *   LDO (Wormhole), FRAX, METIS, RLB
 *       only an unverified wrapped copy, with $200 to $20K of liquidity.
 *       A buy there is a buy of something nobody has vouched for.
 * Revisit when cipher trades on more than Solana.
 *
 * XPL and INX are verified but thin ($70K and $20K of liquidity when added);
 * the table's liquidity column says so on the row.
 */
const BLUE_CHIPS: { symbol: string; mint: string }[] = [
  { symbol: "MET", mint: "METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL" }, // Meteora
  { symbol: "mSOL", mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So" }, // Marinade staked SOL
  { symbol: "MELANIA", mint: "FUAfBo2jgks6gB4Z4LfZkqSZgzNucisEHqnNebaRxM1P" },
  { symbol: "MPLX", mint: "METAewgxyPbgwsseH8T16a39CQ5VyVxZi9zXiDPY18m" }, // Metaplex
  { symbol: "XPL", mint: "XPLTrL1ZH3tZJBdFWbbtrNjK9qoqZWfuhQJnXibbdfT" }, // Plasma
  { symbol: "INX", mint: "inxKXw9V2NDZE7hDijzpJaKKUb97NEPJDTCEEiYg4yY" }, // Infinex
];

/** USDC is a dollar, not a major. JTO and ORCA are already in SOLANA_MARKETS. */
export const MAJOR_MINTS: string[] = [
  ...new Set([
    ...SOLANA_MARKETS.filter((m) => m.symbol !== "USDC").map((m) => m.mint),
    ...BLUE_CHIPS.map((c) => c.mint),
  ]),
];
