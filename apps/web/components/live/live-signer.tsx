"use client";

import { useEffect } from "react";
import { useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { setSigner } from "@/lib/live/client";

/**
 * Hands the embedded wallet's signature to lib/live/client.ts.
 *
 * THE ONLY FILE THAT IMPORTS PRIVY'S SOLANA MODULE — see the trap in
 * CLAUDE.md. It is loaded with next/dynamic, and only for someone the server
 * says is in the real-money beta, so a problem in that module cannot reach
 * the landing page or a paper trader.
 *
 * Renders nothing. `address` is the wallet the SERVER says is this user's;
 * the signer is bound to that one and no other, so an external wallet that
 * happens to be connected can never be the one that signs.
 */
export default function LiveSigner({ address }: { address: string }) {
  const { wallets, ready } = useWallets();
  const { signTransaction } = useSignTransaction();

  useEffect(() => {
    const wallet = ready ? wallets.find((w) => w.address === address) : undefined;
    if (!wallet) {
      setSigner(null);
      return;
    }
    setSigner(async (transaction) => {
      const { signedTransaction } = await signTransaction({ transaction, wallet });
      return signedTransaction;
    });
    return () => setSigner(null);
  }, [ready, wallets, address, signTransaction]);

  return null;
}
