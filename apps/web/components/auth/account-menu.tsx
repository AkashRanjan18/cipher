"use client";

import { forgetAll } from "@/lib/cache/screen-cache";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { useLoginModal } from "./login-modal";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe } from "@/lib/social/client";
import { DepositDialog } from "@/components/live/deposit-dialog";
import { fetchBalance } from "@/lib/wallet/client";
import { money } from "@/lib/format";
import { toggleBlur, useBlur, useBlurShortcut } from "@/lib/privacy/blur";
import { WithdrawDialog } from "@/components/account/withdraw-dialog";
import { RewardsDialog } from "@/components/account/rewards-dialog";
import { BugDialog, SupportDialog } from "@/components/account/support-dialogs";
import { BugIcon, CopyIcon, EyeOffIcon, GearIcon, GiftIcon, HistoryIcon, LogoutIcon, MailIcon, PieIcon, UserIcon } from "./menu-icons";

const row =
  "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 font-sans text-[13.5px] font-semibold text-champagne transition-colors hover:bg-slate";

/**
 * Who you are, and the way out.
 *
 * The terminal header carried a hardcoded "AR" disc for weeks — a placeholder
 * that looked exactly like a working account menu, which is the worst kind. It
 * did not know who was signed in, never showed the wallet, and there was no
 * sign-out anywhere in the product: once you were in, the only way out was
 * clearing site data.
 *
 * THE ADDRESS COMES FROM user.linkedAccounts, NOT from the Solana hooks.
 * Importing @privy-io/react-auth/solana drags in four optional peers Privy
 * does not install, npm resolves them to mutually incompatible versions, and
 * the app renders blank with "Export extendClient doesn't exist in target
 * module". useWallets() from that module also throws on a null connectors
 * object when no connector config is set. The embedded wallet is right here in
 * the user object and needs none of it. This is recorded in CLAUDE.md as a
 * trap; it cost a day once already.
 */

/**
 * Two letters for the disc.
 *
 * Email before name: Privy's Google accounts always carry an email and only
 * sometimes a name, so preferring the name means the disc silently falls back
 * to "?" for some users and not others.
 */
function initials(email: string | null, name: string | null): string {
  const source = (name ?? email ?? "").trim();
  if (!source) return "··";
  const parts = source.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function AccountMenu() {
  const { ready, authenticated, user, logout } = usePrivy();
  const { open: openLogin } = useLoginModal();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const liveToken = useLiveToken();
  /* Your handle, fetched the first time the menu opens — the profile row is
     created then too, so a new user has a page to be followed at. */
  const [handle, setHandle] = useState<string | null>(null);
  useEffect(() => {
    if (!open || handle || !authenticated) return;
    void liveToken()
      .then(fetchMe)
      .then((m) => {
        if (m) setHandle(m.profile.handle);
      });
  }, [open, handle, authenticated, liveToken]);

  /*
   * Deposit and Withdraw, for everyone with a wallet (27 Dec 2026). Deposit
   * used to be limited to the real-money beta because there was no way back
   * out; Withdraw is that way out, so the door is open.
   *
   * `cash` is the wallet's total in dollars, read each time the menu opens.
   * undefined = not read yet, null = the read failed (shown as nothing,
   * never as $0).
   */
  type Dialog = "deposit" | "withdraw" | "rewards" | "support" | "bug";
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [cash, setCash] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!open || !authenticated) return;
    let alive = true;
    void liveToken()
      .then(fetchBalance)
      .then((b) => alive && setCash(b ? b.totalUsd : null));
    return () => {
      alive = false;
    };
  }, [open, authenticated, liveToken]);

  /* ⌘B works on every page that has this menu, which is every page. */
  useBlurShortcut();
  const blurred = useBlur();

  // Clicking anywhere else closes it. On the document, because the click that
  // needs to close this is precisely the one that never reaches it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  /*
   * Restoring. Reserve the 32px and show nothing in it.
   *
   * Rendering nothing at all until ready shifts the whole header sideways a
   * beat after load, and what it moves is the balance the user is looking at.
   */
  if (!ready) {
    return <div className="h-8 w-8 shrink-0 rounded-full bg-raised" aria-hidden />;
  }

  /*
   * Signed out, and that is a legitimate state here — /trade is public, the
   * middleware is a jurisdiction gate rather than an auth gate, and the paper
   * account works without an account.
   *
   * So this needs a way IN. The first version left the placeholder disc
   * rendering forever after a sign-out: a dead grey circle where the avatar
   * had been, with nothing to click and no way back.
   */
  if (!authenticated || !user) {
    return (
      <button
        onClick={openLogin}
        className="shrink-0 whitespace-nowrap rounded-full border border-line px-3 py-1.5 font-sans text-[11px] font-bold text-ash transition-colors hover:border-ash hover:text-champagne"
      >
        Log in
      </button>
    );
  }

  const email = user.google?.email ?? user.email?.address ?? null;
  const name = user.google?.name ?? null;

  /*
   * The embedded Solana wallet.
   *
   * Found by filtering linkedAccounts rather than asking a wallet hook — see
   * the note at the top of this file. walletClientType narrows it to the one
   * Privy created; an external wallet the user linked themselves would also
   * be type "wallet" with chainType "solana", and is not the account cipher
   * trades from.
   */
  const wallet = user.linkedAccounts.find(
    (a) =>
      a.type === "wallet" &&
      a.chainType === "solana" &&
      a.walletClientType === "privy",
  ) as { address: string } | undefined;

  async function copyAddress() {
    if (!wallet) return;
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* Clipboard is blocked in some contexts. The address is on screen and
         selectable either way, so failing silently loses nothing. */
    }
  }

  return (
    <div ref={box} className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account"
        title={email ?? "Account"}
        className="grid h-8 w-8 place-items-center rounded-full bg-accent font-sans text-[11px] font-extrabold text-ink transition-[filter] hover:brightness-110"
      >
        {initials(email, name)}
      </button>

      {open && (
        <div
          role="menu"
          /*
           * bg-ink, NOT bg-panel, and this is the whole reason the menu was
           * unreadable: `--color-panel` goes 55% translucent the moment a
           * wallpaper is chosen (globals.css), so the ticket behind it showed
           * straight through — "Sign out" sitting on top of the $100 button,
           * both legible, neither readable. settings-menu.tsx next door
           * already carries this note; the account menu never got it.
           */
          className="absolute right-0 top-full z-40 mt-2 max-h-[calc(100dvh-5rem)] w-[16.5rem] overflow-y-auto rounded-2xl border border-line bg-ink shadow-2xl"
        >
          {/*
           * Header: who you are, what you have, and the two money buttons.
           * Everything below is one line per place, an icon and a word, the
           * way fomo and Axiom do it (27 Dec 2026: "how cluttered Cipher's
           * profile menu is"). The full address lives in Deposit and in
           * Settings; here it is the short form with a copy button.
           */}
          <div className="px-4 pb-3 pt-3.5">
            <div className="truncate font-sans text-[14px] font-bold text-champagne">{name ?? (handle ? `@${handle}` : email ?? "Signed in")}</div>
            <div className="mt-0.5 flex items-center gap-1.5 font-sans text-[11.5px] text-ash">
              {cash != null && (
                <>
                  <span className="font-mono font-semibold text-champagne" data-private>
                    {money(cash)}
                  </span>
                  <span className="text-mute">·</span>
                </>
              )}
              {wallet ? (
                <button onClick={copyAddress} title="Copy your Solana address" className="flex items-center gap-1 font-mono hover:text-champagne">
                  {copied ? "Copied" : `${wallet.address.slice(0, 4)}…${wallet.address.slice(-4)}`}
                  <CopyIcon />
                </button>
              ) : (
                <span className="text-mute">No wallet yet</span>
              )}
            </div>
            {wallet && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    setOpen(false);
                    setDialog("deposit");
                  }}
                  className="rounded-lg bg-accent py-2 font-sans text-[12px] font-bold text-ink transition-[filter] hover:brightness-110"
                >
                  Deposit
                </button>
                <button
                  onClick={() => {
                    setOpen(false);
                    setDialog("withdraw");
                  }}
                  className="rounded-lg border border-line py-2 font-sans text-[12px] font-bold text-champagne transition-colors hover:border-ash"
                >
                  Withdraw
                </button>
              </div>
            )}
          </div>

          <div className="border-t border-hairline p-1.5">
            {(
              [
                [UserIcon, "Your profile", () => router.push(handle ? `/u/${handle}` : "/settings")],
                [PieIcon, "Portfolio", () => router.push("/portfolio")],
                [HistoryIcon, "History", () => router.push("/history")],
                [GiftIcon, "Rewards", () => setDialog("rewards")],
                [GearIcon, "Settings", () => router.push("/settings")],
              ] as const
            ).map(([Icon, title, go]) => (
              <button
                key={title}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  go();
                }}
                className={row}
              >
                <Icon />
                {title}
              </button>
            ))}
            <button role="menuitemcheckbox" aria-checked={blurred} onClick={toggleBlur} className={row}>
              <EyeOffIcon />
              <span className="flex-1 text-left">Blur balances</span>
              <span className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${blurred ? "bg-action" : "bg-slate ring-1 ring-line"}`}>
                <span className={`absolute top-[3px] h-3 w-3 rounded-full bg-champagne transition-[left] ${blurred ? "left-[17px]" : "left-[3px]"}`} />
              </span>
            </button>
          </div>

          <div className="border-t border-hairline p-1.5">
            {(
              [
                [MailIcon, "Contact support", "support"],
                [BugIcon, "Report a bug", "bug"],
              ] as const
            ).map(([Icon, title, d]) => (
              <button
                key={d}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setDialog(d);
                }}
                className={row}
              >
                <Icon />
                {title}
              </button>
            ))}
            <button
              role="menuitem"
              onClick={async () => {
                setOpen(false);
                await logout();
                forgetAll();
                /* logout() ends the session but does not navigate: land where sign-in started. */
                router.push("/");
              }}
              className={`${row} text-down hover:text-down`}
            >
              <LogoutIcon />
              Log out
            </button>
          </div>
        </div>
      )}

      {dialog === "deposit" && wallet && <DepositDialog address={wallet.address} onClose={() => setDialog(null)} />}
      {dialog === "withdraw" && wallet && <WithdrawDialog address={wallet.address} onClose={() => setDialog(null)} />}
      {dialog === "rewards" && <RewardsDialog onClose={() => setDialog(null)} />}
      {dialog === "support" && <SupportDialog onClose={() => setDialog(null)} onReport={() => setDialog("bug")} />}
      {dialog === "bug" && <BugDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
