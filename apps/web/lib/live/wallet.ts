import { privy } from "../auth/privy.ts";

/**
 * The embedded Solana wallet cipher made for this user, from Privy.
 *
 * ASKED OF THE SERVER, NEVER TAKEN FROM THE REQUEST. The taker on a real
 * order is the wallet whose SOL gets spent; a browser that could name it
 * could build an order against somebody else's address.
 */
export async function walletOf(userId: string): Promise<string | null> {
  const user = await privy().getUser(userId);
  const w = user.linkedAccounts.find(
    (a) => a.type === "wallet" && a.chainType === "solana" && a.walletClientType === "privy",
  );
  return w && "address" in w ? w.address : null;
}
