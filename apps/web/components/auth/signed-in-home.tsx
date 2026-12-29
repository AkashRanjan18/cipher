"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { AFTER_LOGIN } from "./login-modal";

/**
 * The front page is for people who have not logged in. Someone who already
 * has opens cipherlabs.trade and lands on their home page instead, the same
 * page a fresh login lands on (27 Dec 2026).
 */
export function SignedInHome() {
  const { ready, authenticated } = usePrivy();
  const router = useRouter();
  useEffect(() => {
    if (ready && authenticated) router.replace(AFTER_LOGIN);
  }, [ready, authenticated, router]);
  return null;
}
