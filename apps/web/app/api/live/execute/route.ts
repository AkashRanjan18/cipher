import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isLive } from "@/lib/live/gate";
import { walletOf } from "@/lib/live/wallet";
import { liveExecute } from "@/lib/live/jupiter";
import { hasDb } from "@/lib/db/client";
import { recordLiveFill } from "@/lib/db/live";
import { bookAndReport } from "@/lib/live/book";
import { openTicket, readSigned } from "@/lib/live/build";
import { sendAndConfirm } from "@/lib/live/send";

/**
 * Send a swap the person has signed, and write down what happened.
 *
 * The signature on the transaction is the authorisation that matters: this
 * route cannot move anything the wallet's owner did not sign. The session
 * check is so the trail knows who asked.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!isLive(session.userId)) {
    return NextResponse.json({ error: "not in the real-money beta" }, { status: 403 });
  }

  let body: {
    signedTransaction?: unknown;
    requestId?: unknown;
    ticket?: unknown;
    mint?: unknown;
    side?: unknown;
    usd?: unknown;
    said?: unknown;
    quotedOut?: unknown;
    feeBps?: unknown;
    cipherFee?: unknown;
    startedAt?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const signedTransaction = typeof body.signedTransaction === "string" ? body.signedTransaction : "";
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  const ticketToken = typeof body.ticket === "string" ? body.ticket : "";
  const side = body.side === "buy" || body.side === "sell" ? body.side : null;
  const mint = typeof body.mint === "string" ? body.mint : "";
  if (!signedTransaction || (!requestId && !ticketToken) || !side || !mint) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  let result: { ok: boolean; signature: string | null; inAmount: string | null; outAmount: string | null; error: string | null };
  /* For the report: cipher's own numbers from the sealed ticket, never the browser's. */
  let report: { quotedOut?: unknown; feeBps?: unknown; cipherFee?: unknown; startedAt?: unknown; route?: string } = body;
  if (ticketToken) {
    /* cipher built it (lib/live/build.ts): the message must be exactly the
       one sealed, paid by this person's own wallet, and signed. */
    const signed = readSigned(signedTransaction);
    const ticket = signed ? openTicket(ticketToken, signed.message) : null;
    const wallet = await walletOf(session.userId);
    if (!signed || !signed.signed || !ticket || ticket.wallet !== wallet || signed.payer !== wallet || ticket.mint !== mint || ticket.side !== side) {
      return NextResponse.json({ ok: false, signature: null, inAmount: null, outAmount: null, error: "that order is stale or was changed, so it was not sent. Nothing was traded" });
    }
    const landed = await sendAndConfirm({ signedTransaction, wallet: ticket.wallet, mint, lastValidBlockHeight: ticket.lastValidBlockHeight });
    if (!landed.known) {
      return NextResponse.json({
        ok: false,
        unknown: true,
        signature: landed.signature,
        inAmount: null,
        outAmount: null,
        error: `It was sent and no confirmation came back in time, so I can't say yet whether it went through. Check your wallet before trying again.${landed.signature ? ` solscan.io/tx/${landed.signature}` : ""}`,
      });
    }
    /* The swap's own legs, from the chain's balance changes. A sell's SOL is
       what the wallet gained plus what it paid out of it (network and cipher fee). */
    const fee = BigInt(ticket.feeLamports);
    const coinMoved = landed.tokenDelta;
    const solFromSale = landed.lamportsDelta != null && landed.networkFee != null ? landed.lamportsDelta + landed.networkFee + fee : null;
    result = {
      ok: landed.ok,
      signature: landed.signature,
      inAmount: !landed.ok ? null : side === "buy" ? ticket.swapIn : coinMoved != null ? (-coinMoved).toString() : ticket.swapIn,
      outAmount: !landed.ok ? null : side === "buy" ? (coinMoved != null && coinMoved > BigInt(0) ? coinMoved.toString() : null) : solFromSale != null && solFromSale > BigInt(0) ? solFromSale.toString() : null,
      error: landed.error,
    };
    report = {
      quotedOut: ticket.quotedOut,
      feeBps: ticket.feeBps,
      cipherFee: true,
      startedAt: body.startedAt,
      route: "build",
    };
  } else {
    try {
      result = await liveExecute({ signedTransaction, requestId });
    } catch (e) {
      console.error("[cipher] live execute failed:", e);
      /* UNKNOWN, not failed: the transaction was signed and may have been
         sent. Saying "nothing happened" here could be a lie. */
      return NextResponse.json({
        ok: false,
        unknown: true,
        signature: null,
        inAmount: null,
        outAmount: null,
        error:
          "I lost the connection while sending it, so I can't say whether it went through. Check your wallet before trying again.",
      });
    }
  }

  /* The trail must not be able to undo the answer: the swap has already
     happened or not, and a failed insert changes neither. */
  if (hasDb()) {
    try {
      const wallet = (await walletOf(session.userId)) ?? "";
      const fillId = await recordLiveFill({
        userId: session.userId,
        at: Date.now(),
        wallet,
        mint,
        side,
        inAmount: result.inAmount,
        outAmount: result.outAmount,
        usd: typeof body.usd === "number" ? body.usd : null,
        signature: result.signature,
        ok: result.ok,
        error: result.error,
        said: typeof body.said === "string" ? body.said : null,
      });
      if (result.ok && fillId != null) {
        await bookAndReport({ userId: session.userId, wallet, fillId, mint, side, result, body: report });
      }
    } catch (e) {
      console.error("[cipher] live fill not recorded:", result.signature, e);
    }
  }

  return NextResponse.json(result);
}
