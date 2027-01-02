import { NextResponse } from "next/server";
import { liveDiscount } from "@/lib/social/referrals";
import { getSession } from "@/lib/auth/session";
import { isLive, maxUsd, sizeTrade, fromBase, type LiveAmount } from "@/lib/live/gate";
import { walletOf } from "@/lib/live/wallet";
import { holdings } from "@/lib/live/jupiter";
import { fetchBuild, assemble, sealTicket, messageHash } from "@/lib/live/build";
import { buyFee, sellFee } from "@/lib/live/cipher-fee";
import { fetchPrices } from "@/lib/chain/prices";
import { SOL_MINT } from "@/lib/chain/jupiter";
import { checkBuy } from "@/lib/live/safety-check";

/**
 * Build a real swap for the person to sign. Nothing moves here.
 *
 * Authorisation only, per CLAUDE.md: who is asking, whether they are in the
 * beta, whose wallet it is. The sizing is lib/live/gate.ts, which has tests.
 *
 * EVERY NUMBER THAT SIZES THE TRADE IS READ HERE — the price, the balance,
 * the wallet. The browser sends what was said ("$5", "half") and nothing it
 * could have got wrong or been made to lie about.
 */
export const dynamic = "force-dynamic";

function amountOf(v: unknown): LiveAmount | null {
  const a = v as { kind?: unknown; value?: unknown } | null;
  if (!a || typeof a.value !== "number" || !Number.isFinite(a.value)) return null;
  if (a.kind === "usd" || a.kind === "tokens" || a.kind === "percentOfPosition") {
    return { kind: a.kind, value: a.value };
  }
  return null;
}

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!isLive(session.userId)) {
    return NextResponse.json({ error: "not in the real-money beta" }, { status: 403 });
  }

  let body: { mint?: unknown; side?: unknown; amount?: unknown; slippageBps?: unknown; label?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const side = body.side === "buy" || body.side === "sell" ? body.side : null;
  const mint = typeof body.mint === "string" ? body.mint.trim() : "";
  const amount = amountOf(body.amount);
  const label = typeof body.label === "string" ? body.label.slice(0, 20) : "that coin";
  if (!side || !amount || mint.length < 32 || mint.length > 44) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  /* The wallet's cash IS SOL, so there is nothing to buy it with or sell it
     into. Said, rather than swapping SOL for SOL. */
  if (mint === SOL_MINT) {
    return NextResponse.json({
      refusal: "With real money your cash is SOL itself, so there is nothing to swap it for. Pick another coin.",
    });
  }

  try {
    const address = await walletOf(session.userId);
    if (!address) return NextResponse.json({ refusal: "Your wallet is not ready yet. Nothing was traded." });
    /* Buys only. A sell is never refused: getting out must always be possible. */
    if (side === "buy") {
      const unsafe = await checkBuy(mint);
      if (unsafe) return NextResponse.json({ refusal: unsafe });
    }

    const [held, prices, discount] = await Promise.all([holdings(address), fetchPrices([SOL_MINT, mint]), liveDiscount(session.userId)]);
    const coin = prices.get(mint);
    const coinDecimals = held.tokens[mint]?.decimals ?? coin?.decimals ?? 0;
    const sized = sizeTrade({
      side,
      amount,
      solUsd: prices.get(SOL_MINT)?.usd ?? 0,
      coinUsd: coin?.usd ?? 0,
      coinDecimals,
      lamports: BigInt(held.lamports),
      held: BigInt(held.tokens[mint]?.amount ?? "0"),
      label,
      capUsd: maxUsd(),
    });
    if ("refusal" in sized) return NextResponse.json({ refusal: sized.refusal });

    /* cipher's fee is its own SOL transfer inside the swap's transaction
       (lib/live/build.ts): the schedule exactly, nothing to Jupiter. */
    const solUsd = prices.get(SOL_MINT)?.usd ?? 0;
    const bought = side === "buy" ? buyFee({ totalLamports: sized.amount, solUsd, discount }) : null;
    if (side === "buy" && !bought) {
      return NextResponse.json({ refusal: "That is too small to cover the $1 fee. Nothing was traded." });
    }
    const swapIn = bought ? bought.swapLamports : sized.amount;
    const slippage = typeof body.slippageBps === "number" ? Math.round(body.slippageBps) : undefined;
    const { build, error } = await fetchBuild({
      inputMint: side === "buy" ? SOL_MINT : mint,
      outputMint: side === "buy" ? mint : SOL_MINT,
      amount: swapIn.toString(),
      taker: address,
      slippageBps: slippage,
    });
    if (!build) {
      return NextResponse.json({ refusal: `Not placed: ${error ?? "no route for that trade right now"}. Nothing was traded.` });
    }
    const fee = bought
      ? { feeLamports: bought.feeLamports, feeUsd: bought.feeUsd }
      : sellFee({ usd: sized.usd, solUsd, discount, minOutLamports: BigInt(build.otherAmountThreshold) });
    const { transaction, message } = assemble(build, address, fee.feeLamports);
    const feeBps = sized.usd > 0 ? Math.round((fee.feeUsd / sized.usd) * 10_000) : 0;
    const ticket = sealTicket({
      msg: messageHash(message),
      wallet: address,
      mint,
      side,
      swapIn: swapIn.toString(),
      quotedOut: build.outAmount,
      feeLamports: fee.feeLamports.toString(),
      feeBps,
      usd: sized.usd,
      lastValidBlockHeight: build.blockhashWithMetadata.lastValidBlockHeight,
      exp: Date.now() + 90_000,
    });

    const outDecimals = side === "buy" ? coinDecimals : 9;
    return NextResponse.json({
      transaction: Buffer.from(transaction).toString("base64"),
      ticket,
      wallet: address,
      usd: sized.usd,
      /* What the quote says will arrive, in human units, for the receipt. */
      out: fromBase(build.outAmount, outDecimals),
      outBase: build.outAmount,
      outDecimals,
      feeBps,
      /* cipher's fee in dollars: the whole fee, nobody takes a share. */
      feeUsd: fee.feeUsd,
      cipherFee: fee.feeLamports > BigInt(0),
    });
  } catch (e) {
    console.error("[cipher] live order failed:", e);
    return NextResponse.json({ refusal: "I couldn't reach the market just now. Nothing was traded." });
  }
}
