"use client";

import { useEffect } from "react";
import { useExportWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";

/**
 * The account screens' door into Privy's Solana module: sign one transfer,
 * or open Privy's Export key window.
 *
 * Lives in components/live/ because CLAUDE.md allows that module to be
 * imported only here, lazily, behind an error boundary (wallet-actions.tsx).
 * It hands its two functions UP through `onReady` instead of setting the
 * global trade signer in lib/live/client.ts: that one belongs to Sana's
 * LiveSigner, and unmounting this window must not take it away.
 */
export interface WalletApi {
  sign: (transaction: Uint8Array) => Promise<Uint8Array>;
  /** Privy's own window shows the key, on Privy's domain: cipher's code never sees it. */
  exportKey: () => Promise<void>;
}

export default function WalletBridge({ address, onReady }: { address: string; onReady: (api: WalletApi | null) => void }) {
  const { wallets, ready } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { exportWallet } = useExportWallet();

  useEffect(() => {
    const wallet = ready ? wallets.find((w) => w.address === address) : undefined;
    if (!wallet) {
      onReady(null);
      return;
    }
    onReady({
      sign: async (transaction) => (await signTransaction({ transaction, wallet })).signedTransaction,
      exportKey: () => exportWallet({ address }),
    });
    return () => onReady(null);
  }, [ready, wallets, address, signTransaction, exportWallet, onReady]);

  return null;
}
