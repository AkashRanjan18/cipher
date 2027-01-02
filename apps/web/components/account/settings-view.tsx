"use client";

import { forgetAll } from "@/lib/cache/screen-cache";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMfaEnrollment, usePrivy } from "@privy-io/react-auth";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe, saveMe, type Me } from "@/lib/social/client";
import { deleteAccount } from "@/lib/wallet/client";
import { setBlur, useBlur } from "@/lib/privacy/blur";
import { DepositDialog } from "@/components/live/deposit-dialog";
import { useWalletActions } from "@/components/live/wallet-actions";
import { AccountPage } from "./page-shell";
import { Modal, field, label, primary, secondary } from "./modal";
import { WithdrawDialog } from "./withdraw-dialog";
import { BugDialog, SupportDialog, supportCode } from "./support-dialogs";

/**
 * /settings, one section under another (apes' layout): account, appearance,
 * wallet, security, help, leave.
 *
 * Only what works is here. Not yet, and so not shown: a profile photo, banner
 * and bio (no storage for them), notification choices per kind (the push
 * code sends everything), and a list of signed-in sessions (Privy does not
 * expose one).
 */
export function SettingsView() {
  return <AccountPage title="Settings">{(wallet) => <Sections wallet={wallet} />}</AccountPage>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel">
      <h2 className="border-b border-hairline px-4 py-2.5 font-sans text-[10px] font-bold uppercase tracking-[0.12em] text-ash">{title}</h2>
      <div className="divide-y divide-hairline">{children}</div>
    </section>
  );
}

function Row({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="font-sans text-[13px] font-bold text-champagne">{title}</div>
        {hint && <div className="mt-0.5 font-sans text-[11.5px] leading-relaxed text-ash">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

const small =
  "shrink-0 rounded-lg border border-line px-3 py-1.5 font-sans text-[11.5px] font-bold text-champagne transition-colors hover:border-ash disabled:opacity-40";

function Switch({ on, onChange, label: aria }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={aria}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-action" : "bg-slate ring-1 ring-line"}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-champagne transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

type Dialog = "edit" | "deposit" | "withdraw" | "export" | "support" | "bug" | "delete";

function Sections({ wallet }: { wallet: string | null }) {
  const { user, logout } = usePrivy();
  const { showMfaEnrollmentModal } = useMfaEnrollment();
  const router = useRouter();
  const liveToken = useLiveToken();
  const blurred = useBlur();
  const [me, setMe] = useState<Me | null | "failed">(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    void liveToken()
      .then(fetchMe)
      .then((m) => alive && setMe(m ?? "failed"));
    return () => {
      alive = false;
    };
  }, [liveToken]);

  const email = user?.google?.email ?? user?.email?.address ?? null;
  const profile = me && me !== "failed" ? me.profile : null;
  const mfaOn = (user?.mfaMethods?.length ?? 0) > 0;

  async function copyAddress() {
    if (!wallet) return;
    try {
      await navigator.clipboard.writeText(wallet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* selectable on screen */
    }
  }

  async function hideOnProfile(v: boolean) {
    const r = await saveMe(await liveToken(), { hideAmounts: v });
    if ("profile" in r && me && me !== "failed") setMe({ ...me, profile: r.profile });
  }

  return (
    <>
      <Section title="Your account">
        <Row
          title={profile ? (profile.displayName ?? `@${profile.handle}`) : me === "failed" ? "Couldn't load your profile" : "Loading…"}
          hint={
            <>
              {profile && <>@{profile.handle} · </>}
              {email}
            </>
          }
        >
          <div className="flex gap-2">
            {profile && (
              <Link href={`/u/${profile.handle}`} className={small}>
                View profile
              </Link>
            )}
            <button onClick={() => setDialog("edit")} disabled={!profile} className={small}>
              Edit profile
            </button>
          </div>
        </Row>
      </Section>

      <Section title="Appearance">
        <Row title="Blur balances" hint="Blur every dollar amount in Cipher. Shortcut: ⌘B, or Ctrl+B on Windows.">
          <Switch on={blurred} onChange={setBlur} label="Blur balances" />
        </Row>
        <Row title="Hide amounts on my public profile" hint="Others see your trades and percentages, but not dollar sizes.">
          <Switch on={profile?.hideAmounts ?? false} onChange={(v) => void hideOnProfile(v)} label="Hide amounts on my public profile" />
        </Row>
        <Row title="Wallpaper" hint="Pick it from the gear icon in the terminal's top bar." />
      </Section>

      <Section title="Wallet">
        {wallet ? (
          <>
            <div className="px-4 py-3">
              <div className={label}>Solana address</div>
              <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-slate px-3 py-2">
                <p className="min-w-0 flex-1 select-all break-all font-mono text-[11.5px] text-champagne">{wallet}</p>
                <button onClick={copyAddress} className="shrink-0 font-sans text-[11px] font-bold text-ash hover:text-champagne">
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <Row title="Move money" hint="Send SOL in from another wallet, or out to one.">
              <div className="flex gap-2">
                <button onClick={() => setDialog("deposit")} className={small}>
                  Deposit
                </button>
                <button onClick={() => setDialog("withdraw")} className={small}>
                  Withdraw
                </button>
              </div>
            </Row>
            <Row title="History" hint="Every deposit, withdrawal and trade on this wallet.">
              <Link href="/history" className={small}>
                Open
              </Link>
            </Row>
          </>
        ) : (
          <Row title="No wallet yet" hint="Cipher creates one when you log in. Reload if it doesn't appear." />
        )}
      </Section>

      <Section title="Security">
        <Row
          title="Export private key"
          hint="Take your wallet to Phantom or any other app. Cipher never holds your money, and this is the proof: the key is yours."
        >
          <button onClick={() => setDialog("export")} disabled={!wallet} className={small}>
            Export
          </button>
        </Row>
        <Row title="Two-factor login" hint={mfaOn ? "On. Your login asks for a second code." : "Add an authenticator app, so a stolen Google login alone can't get in."}>
          <button onClick={showMfaEnrollmentModal} className={small}>
            {mfaOn ? "Manage" : "Set up"}
          </button>
        </Row>
      </Section>

      <Section title="Help">
        <Row title="Contact support" hint={supportCode(user?.id) ? <>Your support code: <span className="font-mono text-champagne">{supportCode(user?.id)}</span></> : undefined}>
          <button onClick={() => setDialog("support")} className={small}>
            Contact
          </button>
        </Row>
        <Row title="Report a bug" hint="Tell us what broke. The page and your browser are attached.">
          <button onClick={() => setDialog("bug")} className={small}>
            Report
          </button>
        </Row>
      </Section>

      <Section title="Leave">
        <Row title="Log out" hint="End this session on this device.">
          <button
            onClick={async () => {
              await logout();
              forgetAll();
              router.push("/");
            }}
            className={small}
          >
            Log out
          </button>
        </Row>
        <Row title="Delete account" hint="Removes your profile and login. Only possible once your wallet is empty.">
          <button onClick={() => setDialog("delete")} className={`${small} text-down hover:border-down`}>
            Delete
          </button>
        </Row>
      </Section>

      {dialog === "edit" && profile && (
        <EditProfile
          handle={profile.handle}
          name={profile.displayName ?? ""}
          onClose={() => setDialog(null)}
          onSaved={(p) => me && me !== "failed" && setMe({ ...me, profile: p })}
        />
      )}
      {dialog === "deposit" && wallet && <DepositDialog address={wallet} onClose={() => setDialog(null)} />}
      {dialog === "withdraw" && wallet && <WithdrawDialog address={wallet} onClose={() => setDialog(null)} />}
      {dialog === "export" && wallet && <ExportKey address={wallet} onClose={() => setDialog(null)} />}
      {dialog === "support" && <SupportDialog onClose={() => setDialog(null)} onReport={() => setDialog("bug")} />}
      {dialog === "bug" && <BugDialog onClose={() => setDialog(null)} />}
      {dialog === "delete" && profile && <DeleteAccount handle={profile.handle} onClose={() => setDialog(null)} />}
    </>
  );
}

function EditProfile({
  handle: h0,
  name: n0,
  onClose,
  onSaved,
}: {
  handle: string;
  name: string;
  onClose: () => void;
  onSaved: (p: Me["profile"]) => void;
}) {
  const liveToken = useLiveToken();
  const [handle, setHandle] = useState(h0);
  const [name, setName] = useState(n0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    const r = await saveMe(await liveToken(), { handle, displayName: name.trim() || null });
    setBusy(false);
    if ("error" in r) return setError(r.error);
    onSaved(r.profile);
    onClose();
  }
  return (
    <Modal title="Edit profile" onClose={onClose}>
      <div className="mt-4 flex flex-col gap-4">
        <label className="block">
          <span className={label}>Display name</span>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="Optional" className={`${field} mt-1.5 font-sans`} />
        </label>
        <label className="block">
          <span className={label}>Username</span>
          <div className="mt-1.5 flex items-center rounded-lg border border-line bg-slate pl-3 focus-within:border-ash">
            <span className="font-mono text-[12px] text-mute">@</span>
            <input
              value={handle}
              onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20))}
              className="w-full bg-transparent px-1 py-2.5 font-mono text-[12px] text-champagne outline-none"
            />
          </div>
          <span className="mt-1 block font-sans text-[11px] text-mute">3 to 20 characters: letters, numbers, underscores.</span>
        </label>
        {error && <p className="font-sans text-[12px] text-down">{error}</p>}
        <button onClick={save} disabled={busy || handle.length < 3} className={primary}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </Modal>
  );
}

/** A warning first, then Privy's own window. The key is shown on Privy's domain; cipher's code never sees it. */
function ExportKey({ address, onClose }: { address: string; onClose: () => void }) {
  const { api, broken, mount } = useWalletActions(address);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    if (!api) return;
    try {
      await api.exportKey();
      onClose();
    } catch {
      setError("Privy's window couldn't open. Reload the page and try again.");
    }
  }
  return (
    <Modal title="Export private key" onClose={onClose}>
      {mount}
      <div className="mt-4 flex flex-col gap-3">
        <p className="font-sans text-[13px] font-bold text-champagne">Anyone with this key can take everything in your wallet.</p>
        <ul className="list-disc space-y-1 pl-4 font-sans text-[12px] leading-relaxed text-ash">
          <li>Cipher will never ask for it. Neither will support.</li>
          <li>Don&rsquo;t paste it into any website, chat or form.</li>
          <li>Store it offline. If you lose it and your login, the money is gone.</li>
        </ul>
        <p className="font-sans text-[11px] text-mute">It opens in Privy&rsquo;s secure window. Cipher&rsquo;s code never sees the key.</p>
        {broken && <p className="font-sans text-[12px] text-down">Your wallet couldn&rsquo;t load. Reload the page.</p>}
        {error && <p className="font-sans text-[12px] text-down">{error}</p>}
        <div className="flex gap-2">
          <button onClick={onClose} className={secondary}>
            Cancel
          </button>
          <button onClick={go} disabled={!api} className={primary}>
            {api ? "I understand, show it" : "Loading wallet…"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Type your handle, then HOLD for two seconds. The server still refuses while the wallet holds anything. */
function DeleteAccount({ handle, onClose }: { handle: string; onClose: () => void }) {
  const liveToken = useLiveToken();
  const { logout } = usePrivy();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);
  const ready = typed.trim().toLowerCase() === handle && !busy;

  async function run() {
    setBusy(true);
    setError(null);
    const r = await deleteAccount(await liveToken());
    if ("error" in r) {
      setBusy(false);
      setProgress(0);
      return setError(r.error);
    }
    await logout();
    forgetAll();
    router.push("/");
  }
  function hold() {
    if (!ready) return;
    const start = Date.now();
    timer.current = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / 2000);
      setProgress(p);
      if (p >= 1) {
        release();
        void run();
      }
    }, 30);
  }
  function release() {
    if (timer.current != null) window.clearInterval(timer.current);
    timer.current = null;
    setProgress((p) => (p >= 1 ? p : 0));
  }
  useEffect(() => release, []);

  return (
    <Modal title="Delete account" onClose={busy ? () => {} : onClose}>
      <div className="mt-4 flex flex-col gap-3">
        <p className="font-sans text-[12px] leading-relaxed text-ash">
          This removes your profile, followers and login, and can&rsquo;t be undone. Your past trades stay in Cipher&rsquo;s records with no name on
          them. If your wallet still holds anything, Cipher will stop you: withdraw it or export your key first.
        </p>
        <label className="block">
          <span className={label}>Type your username to confirm: {handle}</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className={`${field} mt-1.5`} />
        </label>
        {error && <p className="font-sans text-[12px] text-down">{error}</p>}
        <button
          onPointerDown={hold}
          onPointerUp={release}
          onPointerLeave={release}
          disabled={!ready}
          className="relative w-full overflow-hidden rounded-lg border border-down py-2.5 font-sans text-[12px] font-bold text-down disabled:opacity-40"
        >
          <span className="absolute inset-y-0 left-0 bg-down/25" style={{ width: `${progress * 100}%` }} />
          <span className="relative">{busy ? "Deleting…" : "Hold to delete"}</span>
        </button>
      </div>
    </Modal>
  );
}
