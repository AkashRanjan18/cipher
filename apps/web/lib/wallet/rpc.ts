/**
 * Mainnet RPC for the wallet screens: balance, recipient check, blockhash,
 * send, confirm, history.
 *
 * SOLANA_RPC_URL wins; else Helius if its key is set; else Solana's public
 * endpoint, which is rate-limited but fine for a person pressing Withdraw.
 * cipher: public RPC fallback; set SOLANA_RPC_URL (Helius) before real volume.
 */
export function rpcUrl(): string {
  if (process.env.SOLANA_RPC_URL) return process.env.SOLANA_RPC_URL;
  if (process.env.HELIUS_API_KEY) return `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
  return "https://api.mainnet-beta.solana.com";
}

export async function rpc<T>(method: string, params: unknown[], timeoutMs = 8000): Promise<T> {
  const res = await fetch(rpcUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`rpc ${method}: http ${res.status}`);
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (body.error) throw new Error(`rpc ${method}: ${body.error.message ?? "error"}`);
  return body.result as T;
}

export async function balanceLamports(address: string): Promise<number> {
  const r = await rpc<{ value: number }>("getBalance", [address, { commitment: "confirmed" }]);
  return r.value;
}

export async function accountInfo(address: string): Promise<{ exists: boolean; owner?: string; executable?: boolean }> {
  const r = await rpc<{ value: { owner: string; executable: boolean } | null }>("getAccountInfo", [
    address,
    { encoding: "base64", dataSlice: { offset: 0, length: 0 }, commitment: "confirmed" },
  ]);
  return r.value ? { exists: true, owner: r.value.owner, executable: r.value.executable } : { exists: false };
}

export async function latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
  const r = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [
    { commitment: "confirmed" },
  ]);
  return r.value;
}

/** Submit, then wait up to ~40s for "confirmed". "unknown" is not a failure: the money may still move. */
export async function sendAndConfirm(
  base64: string,
): Promise<{ status: "confirmed"; signature: string } | { status: "failed"; signature?: string; message: string } | { status: "unknown"; signature: string }> {
  let signature: string;
  try {
    signature = await rpc<string>("sendTransaction", [base64, { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 5 }], 15000);
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    return { status: "failed", message: plain(text) };
  }
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const r = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>("getSignatureStatuses", [[signature]]);
      const s = r.value[0];
      if (s?.err) return { status: "failed", signature, message: "The network rejected the transfer. Nothing was sent." };
      if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return { status: "confirmed", signature };
    } catch {
      /* a blip while polling says nothing about the transfer */
    }
  }
  return { status: "unknown", signature };
}

/** Preflight errors are written for developers; say the two that people actually hit. */
function plain(text: string): string {
  if (/insufficient (funds|lamports)/i.test(text)) return "Not enough SOL to cover this and the network fee. Nothing was sent.";
  if (/blockhash not found|expired/i.test(text)) return "That took too long and expired. Nothing was sent. Try again.";
  if (/rent/i.test(text)) return "Solana refused it: a wallet must keep at least 0.00089 SOL or be emptied. Nothing was sent.";
  return "The network refused the transfer. Nothing was sent.";
}
