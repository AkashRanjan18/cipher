import type { Metadata } from "next";
import { Launches } from "@/components/launches/launches";

/* The user's design of 29 Dec 2026, on Beads' live feed. Logic in components/launches and lib/launches. */
export const metadata: Metadata = { title: "Launches — Cipher" };

export default function LaunchesPage() {
  return <Launches />;
}
