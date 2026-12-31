import type { Metadata } from "next";
import { Leaders } from "@/components/people/leaders";

/** /traders: the leaders — top earners, win rate, and what they made copiers. */
export const metadata: Metadata = { title: "Leaderboard — Cipher" };

export default function TradersPage() {
  return <Leaders />;
}
