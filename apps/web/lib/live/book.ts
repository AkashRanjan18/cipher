/**
 * After a real swap lands: book it into the position (what it cost) and
 * write its execution report (quoted vs filled, every fee by name).
 *
 * The amounts are the EXECUTION's, read off Jupiter's answer, and the dollar
 * value is the SOL that actually moved at the price now: nothing the browser
 * says sizes the position. The quote and the fee rate come from the browser
 * (they were the server's own answer a second earlier, passed back); they
 * only feed the report, never the money.
 */

import { fetchPrices } from "../chain/prices.ts";
import { SOL_MINT } from "../chain/jupiter.ts";
import { bookLiveFill, recordExecutionReport } from "../db/live-positions.ts";
import { slippageBps } from "./ledger.ts";
import { feeSplit } from "./fee-split.ts";

export async function bookAndReport(a: {
  userId: string;
  wallet: string;
  fillId: number;
  mint: string;
  side: "buy" | "sell";
  result: { inAmount: string | null; outAmount: string | null };
  body: { quotedOut?: unknown; feeBps?: unknown; cipherFee?: unknown; startedAt?: unknown; route?: string };
}): Promise<void> {
  const { inAmount, outAmount } = a.result;
  if (!inAmount || !outAmount || !/^\d+$/.test(inAmount) || !/^\d+$/.test(outAmount)) return;
  const prices = await fetchPrices([SOL_MINT, a.mint]);
  const solUsd = prices.get(SOL_MINT)?.usd ?? 0;
  const coin = prices.get(a.mint);
  const decimals = coin?.decimals ?? 0;
  const coinBase = a.side === "buy" ? outAmount : inAmount;
  const lamports = a.side === "buy" ? inAmount : outAmount;
  const usd = (Number(lamports) / 1e9) * solUsd;
  const qty = BigInt(coinBase);
  const coinQty = Number(coinBase) / 10 ** decimals;
  const now = Date.now();
  const feeBps = typeof a.body.feeBps === "number" ? a.body.feeBps : null;
  const feeUsd = feeBps != null ? (usd * feeBps) / 10_000 : 0;
  /* cipher's share and Jupiter's (lib/live/fee-split.ts). */
  /* On /build the fee is cipher's own transfer and nobody takes a share. */
  const split = a.body.route === "build" ? { cipher: feeUsd, jupiter: 0 } : feeSplit(feeUsd, a.body.cipherFee === true);

  if (solUsd > 0 && qty > BigInt(0)) {
    await bookLiveFill({ userId: a.userId, wallet: a.wallet, mint: a.mint, decimals, side: a.side, qty, usd, feeUsd, at: now });
  }
  const quoted = typeof a.body.quotedOut === "string" && /^\d+$/.test(a.body.quotedOut) ? a.body.quotedOut : null;
  const started = typeof a.body.startedAt === "number" ? a.body.startedAt : null;
  await recordExecutionReport({
    liveFillId: a.fillId,
    userId: a.userId,
    at: now,
    mint: a.mint,
    side: a.side,
    usd: solUsd > 0 ? usd : null,
    quotedOut: quoted,
    actualOut: outAmount,
    quotedPriceUsd: coin?.usd ?? null,
    fillPriceUsd: coinQty > 0 && solUsd > 0 ? usd / coinQty : null,
    slippageBps: quoted ? slippageBps(Number(quoted), Number(outAmount)) : null,
    cipherFeeUsd: feeBps != null ? split.cipher : null,
    jupiterFeeUsd: feeBps != null ? split.jupiter : null,
    latencyMs: started && now - started > 0 && now - started < 600_000 ? now - started : null,
  });
}
