import type { Metadata } from "next";
import { Traders } from "@/components/traders/traders";

/** /traders: the leaderboard and the feed, on a page of their own. */
export const metadata: Metadata = { title: "Traders — Cipher" };

export default function TradersPage() {
  return <Traders />;
}
