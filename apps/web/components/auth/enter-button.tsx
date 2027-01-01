"use client";

import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { AFTER_LOGIN, useLoginModal } from "./login-modal";

/**
 * The homepage's ways in: Start trading, Launch terminal and the Cipher logo
 * at the foot (2 Jan 2027, the user: every one goes to the home page, and
 * the login appears the moment it is clicked). Signed in, it goes straight
 * to the home page; signed out, it opens the login, and a finished login
 * lands on the home page (SignedInHome). Unstyled: each place brings its own.
 */
export function EnterButton({ className = "", children, label }: { className?: string; children: React.ReactNode; label?: string }) {
  const { authenticated } = usePrivy();
  const { open } = useLoginModal();
  const router = useRouter();
  return (
    <button type="button" aria-label={label} onClick={() => (authenticated ? router.push(AFTER_LOGIN) : open())} className={className}>
      {children}
    </button>
  );
}
