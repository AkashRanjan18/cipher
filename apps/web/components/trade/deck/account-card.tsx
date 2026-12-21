"use client";

import { usePaperAccount } from "@/lib/account/store";
import { positionOf } from "@/lib/account/paper";
import { useTriggers } from "@/lib/triggers/store";
import { useLiveAccount } from "@/lib/live/use-live-account";
import { money, units } from "@/lib/format";
import { ResetPaperButton } from "../reset-paper";

/**
 * The card under the ticket (21 Dec 2026, the user's design), with only the
 * numbers cipher actually has.
 *
 * The design's headline was total equity with a "today" change. Equity needs
 * every holding marked at once and "today" needs a stored midnight balance —
 * neither exists — so the big number is cash, labelled as cash. Deposit and
 * Withdraw are left out: paper money has nothing to deposit, and a live
 * wallet is funded from the wallet itself. Reset is the paper account's one
 * real action, so it is the one button.
 */
export function AccountCard({ mint, coin, price }: { mint: string | null; coin: string; price: number | undefined }) {
  const { account, hydrated } = usePaperAccount();
  const { armed, waiting } = useTriggers();
  const { live } = useLiveAccount();
  const real = live.live === true;

  const held = mint ? positionOf(account, mint).qty : 0;
  const liveHolding = real && mint ? live.tokens?.[mint] : undefined;
  const liveHeld = liveHolding ? Number(liveHolding.amount) / 10 ** liveHolding.decimals : 0;
  const coins = real ? liveHeld : held;

  return (
    <section aria-label="Account" className="deck-card p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[14px] font-semibold">Account</h2>
        <span className="deck-badge">{real ? "LIVE" : "PAPER"}</span>
      </div>

      <div className="mt-3 font-mono text-[26px] font-medium tabular-nums">
        {real
          ? live.sol == null
            ? "—"
            : `${live.sol.toFixed(4)} SOL`
          : hydrated
            ? money(account.usdc)
            : "—"}
      </div>
      <div className="text-[12px] text-(--d-muted)">
        {real
          ? live.sol != null && live.solUsd
            ? `${money(live.sol * live.solUsd)} in your wallet`
            : "in your wallet"
          : "cash to trade with"}
      </div>

      <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-[13px]">
        <dt className="text-(--d-muted)">Open orders</dt>
        <dd className="text-right font-mono">{armed.length + waiting.length}</dd>
        <dt className="text-(--d-muted)">{coin} held</dt>
        <dd className="text-right font-mono">
          {coins > 0 ? `${units(coins)}${price ? ` · ${money(coins * price)}` : ""}` : "0"}
        </dd>
      </dl>

      {!real && (
        <div className="mt-4 flex items-center justify-between border-t border-(--d-line) pt-3 text-[12px] text-(--d-muted)">
          <span>Paper money. Nothing touches the chain.</span>
          <ResetPaperButton />
        </div>
      )}
    </section>
  );
}
