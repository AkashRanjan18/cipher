"use client";

import { Component, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { WalletApi } from "./wallet-bridge";

export type { WalletApi };

/* Privy's Solana module, downloaded only when a wallet window opens. */
const WalletBridge = dynamic(() => import("./wallet-bridge"), { ssr: false });

/** Same fence as live-mount.tsx: if Privy's module throws, the window says so and the page survives. */
class Fence extends Component<{ children: ReactNode; onBroken: () => void }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[cipher] the wallet module failed to load:", error);
    this.props.onBroken();
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

/**
 * `api` is null while Privy loads, and stays null if it never does.
 * `broken` says which: a window can then say "couldn't load your wallet"
 * instead of spinning forever.
 */
export function useWalletActions(address: string | null | undefined): { api: WalletApi | null; broken: boolean; mount: ReactNode } {
  const [api, setApi] = useState<WalletApi | null>(null);
  const [broken, setBroken] = useState(false);
  const mount = address ? (
    <Fence onBroken={() => setBroken(true)}>
      <WalletBridge address={address} onReady={setApi} />
    </Fence>
  ) : null;
  return { api, broken, mount };
}
