import type { Metadata } from "next";
import { Launches } from "@/components/launches/launches";

/**
 * /beads — every new Solana coin, live, in three lanes. Public, like /trade.
 *
 * 31 Dec 2026, the user: the old Beads page is gone and Launches took its
 * name and its address. The page shown is the Launches design; the old one
 * (components/beads/beads.tsx) is no longer linked from anywhere.
 */
export const metadata: Metadata = { title: "Beads — Cipher" };

export default function BeadsPage() {
  return <Launches />;
}
