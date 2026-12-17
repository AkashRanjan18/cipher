"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { useLoginModal } from "./login-modal";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe } from "@/lib/social/client";
import { fetchLiveAccount } from "@/lib/live/client";
import { DepositDialog } from "@/components/live/deposit-dialog";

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
   * Deposit is offered only to the real-money beta (LIVE_USERS), because
   * withdraw does not exist yet. Inviting money into a wallet with no way
   * back out of cipher is a trap, so the door opens to everyone when
   * withdraw ships, not before.
   */
  const [live, setLive] = useState(false);
  const [depositing, setDepositing] = useState(false);
  useEffect(() => {
    if (!open || live || !authenticated) return;
    void liveToken()
      .then((t) => (t ? fetchLiveAccount(t) : { live: false }))
      .then((a) => setLive(a.live));
  }, [open, live, authenticated, liveToken]);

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
          className="absolute right-0 top-full z-40 mt-2 w-[17.5rem] overflow-hidden rounded-xl border border-line bg-ink shadow-2xl"
        >
          <div className="border-b border-hairline px-3 py-2.5">
            <div className="truncate font-sans text-[12px] font-bold text-champagne">
              {name ?? email ?? "Signed in"}
            </div>
            {name && email && (
              <div className="truncate font-sans text-[10.5px] text-ash">{email}</div>
            )}
          </div>

          <div className="px-3 py-2.5">
            <div className="font-sans text-[9.5px] font-bold uppercase tracking-[0.11em] text-ash">
              Solana wallet
            </div>
            {wallet ? (
              /*
               * THE WHOLE ADDRESS, ON TWO LINES.
               *
               * It was truncated to ESAf…8QCF, which is enough to recognise a
               * wallet you already know and useless for everything else: you
               * cannot check it against an explorer, read it to someone, or
               * see that funds went to the right place. A header disc has an
               * excuse for four characters; the panel you opened to find the
               * address does not.
               *
               * select-all so one click takes the whole string, for the
               * contexts where the clipboard API is blocked and for anyone
               * who would rather see what they are copying.
               */
              <div className="mt-1 rounded-lg bg-slate px-2 py-2">
                <p className="select-all break-all font-mono text-[11px] leading-[1.5] text-champagne">
                  {wallet.address}
                </p>
                <button
                  onClick={copyAddress}
                  className="mt-1.5 w-full rounded-md border border-line py-1 font-sans text-[10px] font-bold uppercase tracking-[0.1em] text-ash transition-colors hover:border-ash hover:text-champagne"
                >
                  {copied ? "Copied" : "Copy address"}
                </button>
                {live && (
                  <button
                    onClick={() => {
                      setOpen(false);
                      setDepositing(true);
                    }}
                    className="mt-1.5 w-full rounded-md bg-accent py-1.5 font-sans text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink transition-[filter] hover:brightness-110"
                  >
                    Deposit
                  </button>
                )}
              </div>
            ) : (
              /* Privy creates it on login for users without one, so this is
                 either a first render or a genuine failure. Saying which is
                 not possible from here, so say neither. */
              <p className="mt-1 font-sans text-[11px] leading-relaxed text-mute">
                No embedded wallet on this account yet.
              </p>
            )}
          </div>

          <button
            onClick={() => {
              setOpen(false);
              if (handle) router.push(`/u/${handle}`);
            }}
            disabled={!handle}
            role="menuitem"
            className="w-full border-t border-hairline px-3 py-2.5 text-left font-sans text-[12px] font-bold text-champagne transition-colors hover:bg-slate disabled:text-mute"
          >
            {handle ? `Your profile · @${handle}` : "Your profile…"}
            <span className="block font-normal text-[10.5px] text-ash">
              Handle, privacy and your referral link
            </span>
          </button>

          <button
            onClick={async () => {
              setOpen(false);
              await logout();
              /*
               * logout() ENDS THE SESSION; IT DOES NOT NAVIGATE.
               *
               * Without this you stay on /trade, signed out, watching the
               * avatar turn into a placeholder — which reads as the button
               * having half worked. Sign out should land where sign in
               * started.
               */
              router.push("/");
            }}
            role="menuitem"
            className="w-full border-t border-hairline px-3 py-2.5 text-left font-sans text-[12px] font-bold text-ash transition-colors hover:bg-slate hover:text-down"
          >
            Sign out
          </button>
        </div>
      )}

      {depositing && wallet && (
        <DepositDialog address={wallet.address} onClose={() => setDepositing(false)} />
      )}
    </div>
  );
}
