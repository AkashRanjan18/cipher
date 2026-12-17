import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isLive } from "@/lib/live/gate";
import { walletOf } from "@/lib/live/wallet";
import * as svc from "@/lib/live/trigger/service";
import { recordLiveOrder } from "@/lib/db/live-orders";
import { hasDb } from "@/lib/db/client";
import { accessFor, keepSession } from "@/lib/live/trigger/watch";
import { checkBuy } from "@/lib/live/safety-check";
import { SOL_MINT } from "@/lib/chain/jupiter";

/**
 * Real stop losses, targets and limit orders, held by Jupiter.
 *
 * Authorisation only, per CLAUDE.md: signed in, in the real-money beta,
 * and the wallet is the one Privy says is theirs. What each step does is
 * lib/live/trigger/service.ts; how much it holds is plan.ts, which has tests.
 */
export const dynamic = "force-dynamic";

const str = (v: unknown, max = 20_000) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!isLive(session.userId)) return NextResponse.json({ error: "not in the real-money beta" }, { status: 403 });

  let b: Record<string, unknown>;
  try {
    b = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const bad = NextResponse.json({ error: "bad request" }, { status: 400 });

  try {
    const address = await walletOf(session.userId);
    if (!address) return NextResponse.json({ refusal: "Your wallet is not ready yet. Nothing was placed." });
    const jwt = str(b.jwt, 4000);

    switch (b.op) {
      case "challenge":
        return NextResponse.json(await svc.challenge(address));
      case "verify": {
        const signed = str(b.signedTransaction);
        if (!signed) return bad;
        const v = await svc.verify(address, signed);
        /*
         * The server keeps the session (sealed) so it can book fills with
         * every tab closed, and the tab gets the access token only: two
         * holders rotating one refresh token would get it revoked.
         */
        if (typeof v.accessToken === "string" && typeof v.refreshToken === "string" && hasDb()) {
          try {
            const kept = await keepSession(session.userId, address, { accessToken: v.accessToken, refreshToken: v.refreshToken, expiresAt: v.expiresAt });
            if (kept) return NextResponse.json({ accessToken: v.accessToken, expiresAt: v.expiresAt, held: true });
          } catch (e) {
            console.error("[cipher] jupiter session not kept:", e);
          }
        }
        return NextResponse.json(v);
      }
      case "refresh": {
        if (hasDb()) {
          const a = await accessFor(session.userId, address).catch(() => null);
          if (a) return NextResponse.json({ accessToken: a.token, expiresAt: new Date(a.expiresAt).toISOString(), held: true });
        }
        const token = str(b.refreshToken, 4000);
        return token ? NextResponse.json(await svc.refresh(token)) : NextResponse.json({ error: "no session" });
      }
      case "check": {
        const mint = str(b.mint, 44);
        const buy = b.buy as { kind?: unknown; value?: unknown } | null;
        if (!mint || !Array.isArray(b.exits) || !buy || typeof buy.value !== "number") return bad;
        /* A limit buy is a buy: the same safety refusal as the market one. */
        const unsafe = await checkBuy(mint);
        if (unsafe) return NextResponse.json({ refusal: unsafe });
        return NextResponse.json(
          await svc.check(address, { mint, label: str(b.label, 20) ?? "that coin", exits: b.exits as svc.PrepareRequest["exits"], buy: buy as never }),
        );
      }
      case "prepare": {
        const mint = str(b.mint, 44);
        if (!jwt || !mint || mint.length < 32 || !Array.isArray(b.exits)) return bad;
        const fill = b.fill as { price?: unknown; qty?: unknown } | null;
        return NextResponse.json(
          await svc.prepare(address, jwt, {
            mint,
            label: (str(b.label, 20) ?? "that coin"),
            entry: (b.entry ?? null) as svc.PrepareRequest["entry"],
            exits: b.exits as svc.PrepareRequest["exits"],
            fill:
              fill && typeof fill.price === "number" && typeof fill.qty === "string" && /^\d+$/.test(fill.qty)
                ? { price: fill.price, qty: fill.qty }
                : null,
          }),
        );
      }
      case "create": {
        const reqId = str(b.depositRequestId, 200);
        const signed = str(b.depositSignedTx);
        const order = b.order as Record<string, unknown> | null;
        if (!jwt || !reqId || !signed || !order || typeof order !== "object") return bad;
        /* Checked again here, because this is the step that sends money. */
        if (order.inputMint === SOL_MINT && typeof order.outputMint === "string") {
          const unsafe = await checkBuy(order.outputMint);
          /* `error`, because that is the key the client reads from create. */
          if (unsafe) return NextResponse.json({ error: unsafe });
        }
        const r = await svc.create(address, jwt, order, reqId, signed);
        /* The trail: sentence beside order, whatever Jupiter answered.
           A failed insert never changes what happened to the order. */
        try {
          await recordLiveOrder({
            userId: session.userId,
            at: Date.now(),
            wallet: address,
            mint: String(order.triggerMint ?? order.inputMint ?? ""),
            kind: String(order.orderType ?? ""),
            spec: JSON.stringify(order),
            says: str(b.says, 300),
            jupiterId: typeof r.id === "string" ? r.id : null,
            signature: typeof r.txSignature === "string" ? r.txSignature : null,
            outcome: r.id ? "placed" : r.unknown ? "unknown" : "refused",
            error: typeof r.error === "string" ? r.error : typeof r.unknown === "string" ? r.unknown : null,
            said: str(b.said, 400),
          });
        } catch (e) {
          console.error("[cipher] live order not recorded:", r.id ?? "(no id)", e);
        }
        return NextResponse.json(r);
      }
      case "sync":
        return jwt ? NextResponse.json(await svc.sync(session.userId, address, jwt)) : bad;
      case "list":
        return jwt ? NextResponse.json(await svc.list(jwt, b.state === "past" ? "past" : "active")) : bad;
      case "cancel": {
        const id = str(b.id, 100);
        return jwt && id ? NextResponse.json(await svc.cancel(jwt, id)) : bad;
      }
      case "confirmCancel": {
        const id = str(b.id, 100);
        const signed = str(b.signedTransaction);
        const cancelRequestId = str(b.cancelRequestId, 200);
        return jwt && id && signed && cancelRequestId
          ? NextResponse.json(await svc.confirmCancel(jwt, id, signed, cancelRequestId))
          : bad;
      }
      default:
        return bad;
    }
  } catch (e) {
    console.error("[cipher] live trigger failed:", b.op, e);
    return NextResponse.json({ error: "I couldn't reach Jupiter just now." }, { status: 502 });
  }
}
