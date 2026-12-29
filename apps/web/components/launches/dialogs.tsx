"use client";

import { useState, type ReactNode } from "react";
import { Modal } from "@/components/account/modal";
import { CHECKS, LANES, METRICS, metricsFor, type Lane, type Metric, type Rule } from "@/lib/launches/view";
import type { LaunchSettings } from "./settings";

/**
 * The three windows on the Launches page: Filter (one lane), Display (what
 * every row shows) and One-tap buy (the amounts and the slippage limit).
 *
 * Each edits a draft and writes it only on Save, so Cancel and Escape leave
 * the page exactly as it was.
 */

const num = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

function Box({ value, onChange, pre, suf, ph, label }: { value: string; onChange: (v: string) => void; pre?: string; suf?: string; ph?: string; label: string }) {
  return (
    <label className="flex items-center rounded-[10px] border border-line bg-slate px-2.5 text-ash focus-within:border-action">
      {pre}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="decimal"
        placeholder={ph}
        aria-label={label}
        className="min-h-[40px] w-full bg-transparent font-sans text-[15px] text-champagne outline-none placeholder:text-mute"
      />
      {suf}
    </label>
  );
}

function Shell({ title, note, onClose, onSave, children }: { title: string; note: string; onClose: () => void; onSave: () => void; children: ReactNode }) {
  return (
    <Modal title={title} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <p className="mb-3 mt-1 font-sans text-[13px] text-ash">{note}</p>
        {children}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-11 rounded-full border border-line px-4 font-sans text-[13.5px] font-medium text-ash hover:text-champagne">
            Cancel
          </button>
          <button type="submit" className="min-h-11 rounded-xl bg-champagne px-5 font-sans text-[13.5px] font-semibold text-ink">
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

const unitBits = (m: Metric) => {
  const u = METRICS[m].unit;
  return { pre: u === "$" ? "$" : undefined, suf: u === "%" ? "%" : u === "SOL" ? "SOL" : u === "min" ? "min" : undefined };
};

export function FilterDialog({ lane, s, onSave, onClose }: { lane: Lane; s: LaunchSettings; onSave: (rules: Rule[]) => void; onClose: () => void }) {
  const ms = metricsFor(lane);
  const read = (m: Metric, op: ">" | "<") => {
    const r = s.rules.find((r) => r.lane === lane && r.m === m && "op" in r && r.op === op);
    return r && "v" in r ? String(r.v) : "";
  };
  const [lo, setLo] = useState<Record<string, string>>(Object.fromEntries(ms.map((m) => [m, read(m, ">")])));
  const [hi, setHi] = useState<Record<string, string>>(Object.fromEntries(ms.map((m) => [m, read(m, "<")])));
  const [links, setLinks] = useState(s.rules.some((r) => r.lane === lane && r.m === "links"));

  const save = () => {
    const mine: Rule[] = [];
    for (const m of ms) {
      const a = num(lo[m] ?? "");
      const b = num(hi[m] ?? "");
      if (a !== null) mine.push({ lane, m, op: ">", v: a });
      if (b !== null) mine.push({ lane, m, op: "<", v: b });
    }
    if (links) mine.push({ lane, m: "links" });
    onSave([...s.rules.filter((r) => r.lane !== lane), ...mine]);
  };

  return (
    <Shell title={`Filter: ${LANES[lane].title}`} note="Leave a box empty to ignore it. A coin whose figure isn't known yet is left out." onClose={onClose} onSave={save}>
      {ms.map((m) => (
        <div key={m} className="mb-2 grid grid-cols-[minmax(0,1fr)_96px_96px] items-center gap-2">
          <span className="font-sans text-[13.5px] text-champagne">{METRICS[m].label}</span>
          <Box value={lo[m] ?? ""} onChange={(v) => setLo((p) => ({ ...p, [m]: v }))} {...unitBits(m)} ph="At least" label={`${METRICS[m].label} at least`} />
          <Box value={hi[m] ?? ""} onChange={(v) => setHi((p) => ({ ...p, [m]: v }))} {...unitBits(m)} ph="At most" label={`${METRICS[m].label} at most`} />
        </div>
      ))}
      <label className="mt-1 flex min-h-[42px] items-center gap-2.5 font-sans text-[13.5px] text-champagne">
        <input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} className="size-[18px] accent-action" />
        Has an X account, website or Telegram
      </label>
    </Shell>
  );
}

export function DisplayDialog({ s, onSave, onClose }: { s: LaunchSettings; onSave: (n: Pick<LaunchSettings, "show" | "lim">) => void; onClose: () => void }) {
  const [show, setShow] = useState(s.show);
  const [lim, setLim] = useState<Record<string, string>>(Object.fromEntries(CHECKS.map((c) => [c, String(s.lim[c])])));
  return (
    <Shell
      title="Display"
      note="Choose what each coin shows."
      onClose={onClose}
      onSave={() => onSave({ show, lim: Object.fromEntries(CHECKS.map((c) => [c, num(lim[c] ?? "") ?? s.lim[c]])) as LaunchSettings["lim"] })}
    >
      {(
        [
          ["chk", "Who holds it"],
          ["flow", "Volume, trades and holders"],
        ] as const
      ).map(([k, t]) => (
        <label key={k} className="flex min-h-[42px] items-center gap-2.5 font-sans text-[13.5px] text-champagne">
          <input type="checkbox" checked={show[k]} onChange={(e) => setShow((p) => ({ ...p, [k]: e.target.checked }))} className="size-[18px] accent-action" />
          {t}
        </label>
      ))}
      <h3 className="mb-2 mt-4 font-sans text-[14px] font-semibold text-champagne">Underline a figure above</h3>
      {CHECKS.map((c) => (
        <div key={c} className="mb-2 grid grid-cols-[minmax(0,1fr)_104px] items-center gap-2">
          <span className="font-sans text-[13.5px] text-champagne">{METRICS[c].label}</span>
          <Box value={lim[c] ?? ""} onChange={(v) => setLim((p) => ({ ...p, [c]: v }))} suf={c === "bun" ? undefined : "%"} label={`${METRICS[c].label} limit`} />
        </div>
      ))}
    </Shell>
  );
}

export function QuickDialog({ s, onSave, onClose }: { s: LaunchSettings; onSave: (n: Pick<LaunchSettings, "sizes" | "size" | "slip">) => void; onClose: () => void }) {
  const [sizes, setSizes] = useState(s.sizes.map(String));
  const [slip, setSlip] = useState(String(s.slip));
  const save = () => {
    const next = sizes.map((v, i) => {
      const n = num(v);
      return n !== null && n > 0 ? n : s.sizes[i]!;
    });
    const at = s.sizes.indexOf(s.size);
    const sl = num(slip);
    onSave({ sizes: next, size: next[at < 0 ? 1 : at]!, slip: sl !== null && sl > 0 ? Math.min(50, sl) : s.slip });
  };
  return (
    <Shell
      title="One-tap buy"
      note="The Buy button on every coin spends the chosen amount straight away, on your paper balance. Cipher's fee comes out of it."
      onClose={onClose}
      onSave={save}
    >
      {sizes.map((v, i) => (
        <div key={i} className="mb-2 grid grid-cols-[minmax(0,1fr)_120px] items-center gap-2">
          <span className="font-sans text-[13.5px] text-champagne">Amount {i + 1}</span>
          <Box value={v} onChange={(x) => setSizes((p) => p.map((y, j) => (j === i ? x : y)))} pre="$" label={`Amount ${i + 1}`} />
        </div>
      ))}
      <div className="mb-2 grid grid-cols-[minmax(0,1fr)_120px] items-center gap-2">
        <span className="font-sans text-[13.5px] text-champagne">Slippage limit</span>
        <Box value={slip} onChange={setSlip} suf="%" label="Slippage limit" />
      </div>
    </Shell>
  );
}
