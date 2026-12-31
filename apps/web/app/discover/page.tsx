import { Suspense } from "react";
import type { Metadata } from "next";
import { Discover } from "@/components/discover/discover";

/**
 * /discover?list=top|trending|major|verified. Public, like /trade and /beads.
 * Suspense because the list is read from the address, which Next only hands
 * a client component inside a boundary.
 */
export const metadata: Metadata = { title: "Discover — Cipher" };

export default function DiscoverPage() {
  return (
    <Suspense>
      <Discover />
    </Suspense>
  );
}
