import type { Metadata } from "next";
import { Beads } from "@/components/beads/beads";

/**
 * /beads — every new Solana coin, live. Public, like /trade: watching costs
 * nothing and commits nothing, so it is not behind a sign-in.
 */
export const metadata: Metadata = { title: "Beads — Cipher" };

export default function BeadsPage() {
  return <Beads />;
}
