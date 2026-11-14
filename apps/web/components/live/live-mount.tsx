"use client";

import { Component, type ReactNode } from "react";
import dynamic from "next/dynamic";

/* Privy's Solana module, downloaded only by someone trading real money. */
const LiveSigner = dynamic(() => import("./live-signer"), { ssr: false });

/**
 * The signer, fenced.
 *
 * Privy's Solana module has already blanked this app once (see the trap in
 * CLAUDE.md). If it throws again it throws HERE, and what is lost is the
 * signer: a real trade is then refused with "wallet is still loading", and
 * the chart, the prompt and everything else stay on screen.
 */
class Fence extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[cipher] the real-money signer failed to load:", error);
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

export function LiveMount({ address }: { address: string }) {
  return (
    <Fence>
      <LiveSigner address={address} />
    </Fence>
  );
}
