/**
 * One websocket to Helius, watching many accounts. Solana pushes the new
 * contents of an account the moment a transaction changes it, so there is
 * no polling and no five-second delay: a buy lands, the curve changes, and
 * cipher hears about it in the same breath.
 *
 * Every watched account is remembered here, so a dropped connection comes
 * back with all of them resubscribed. Without that, a reconnect would leave
 * every price on screen silently frozen at its last value.
 *
 * cipher: one socket, capped at MAX accounts (Helius free: 1,000). Past that the upgrade is a
 * second socket, or Helius's paid streaming.
 */
import { keep } from "./keeper.ts";

/*
 * WHEN HELIUS IS SPENT, SOLANA'S OWN PUBLIC NODE (31 Dec 2026).
 *
 * The free Helius plan has a monthly allowance. On 19 Dec it ran out and
 * Helius answered every read and every socket with 429 "max usage reached"
 * for twelve days: no live prices, so new coins could not reach Final
 * Stretch or stay in Migrated until Jupiter caught up, up to 19 minutes
 * behind Axiom. Solana's public endpoint speaks the same JSON-RPC and the
 * same accountSubscribe, free, at a lower rate limit. So:
 *
 *   a read that comes back "max usage reached" marks Helius spent and is
 *   asked again of the public node at once;
 *   the socket reads its URL on every dial, so the next redial goes public;
 *   every ten minutes Helius is asked once, and when its allowance resets
 *   the relay moves back.
 */
let PUBLIC_HTTP = "https://api.mainnet-beta.solana.com";
let PUBLIC_WS = "wss://api.mainnet-beta.solana.com";
/**
 * A better backup than Solana's public node, when there is one (2 Jan 2027):
 * Alchemy's Solana endpoint, same JSON-RPC and accountSubscribe, a far larger
 * free allowance and no shared public rate limit. Called once at start when
 * ALCHEMY_API_KEY is set; without it the public node stays the backup.
 */
export function useBackup(http: string, ws: string): void {
  PUBLIC_HTTP = http;
  PUBLIC_WS = ws;
}
let spent = false;
export const heliusSpent = () => spent;
const httpUrl = (key: string) => (spent || !key ? PUBLIC_HTTP : `https://mainnet.helius-rpc.com/?api-key=${key}`);
const wsUrl = (key: string) => (spent || !key ? PUBLIC_WS : `wss://mainnet.helius-rpc.com/?api-key=${key}`);

/** Ask Helius once whether it is serving; flips `spent` either way. */
export async function probeHelius(key: string, log: (l: string) => void = () => {}): Promise<void> {
  if (!key) return;
  try {
    const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${key}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      signal: AbortSignal.timeout(8_000),
    });
    const text = await res.text();
    const now = res.status === 429 && /max usage/i.test(text);
    if (now !== spent) log(now ? "Helius allowance used up: using Solana's public node" : "Helius serving again: back on Helius");
    spent = now;
  } catch {
    /* A network blip says nothing about the allowance. */
  }
}

const MAX = 900; // Helius allows 1,000 subscriptions on one socket

/*
 * THE FREE PLAN ANSWERS ~10 READS A SECOND, AND SAYS SO IN PLAIN TEXT.
 * A screen opening with 60 tokens used to fire ~180 reads in one instant;
 * Helius answered "Too Many Requests" (not JSON), the parse threw, and the
 * token that lost the draw was never priced live — measured 3 Dec 2026 on
 * CatBoy, the busiest coin on the board. Every read now waits its turn: at
 * most RATE a second, urgent ones first, and a 429 is retried, not dropped.
 * cipher: one process, one queue; a paid plan raises RATE, nothing else.
 */
const RATE = 8;
const queues: { urgent: (() => void)[]; low: (() => void)[] } = { urgent: [], low: [] };
let tokens = RATE;
setInterval(() => {
  tokens = RATE;
  drain();
}, 1000).unref();
function drain(): void {
  while (tokens > 0) {
    const next = queues.urgent.shift() ?? queues.low.shift();
    if (!next) return;
    tokens--;
    next();
  }
}
const turn = (low: boolean) => new Promise<void>((r) => {
  (low ? queues.low : queues.urgent).push(r);
  drain();
});

/** One ordinary question to Helius (a "read"): 1 credit. `low` waits behind everything urgent. */
export async function rpc<T = any>(apiKey: string, method: string, params: unknown[], low = false): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await turn(low);
    const res = await fetch(httpUrl(apiKey), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (res.status === 429 && !spent && /max usage/i.test(await res.clone().text())) {
      spent = true;
      continue;
    }
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
      continue;
    }
    const text = await res.text();
    let j: any;
    try {
      j = JSON.parse(text);
    } catch {
      throw new Error(`${method}: HTTP ${res.status} ${text.slice(0, 60)}`);
    }
    if (j.error) throw new Error(`${method}: ${j.error.message}`);
    return j.result as T;
  }
}

/** Accounts in one read, 100 at a time. null where an account does not exist. */
export async function readMany(apiKey: string, accounts: string[]): Promise<({ data: Buffer; slot: number } | null)[]> {
  const out: ({ data: Buffer; slot: number } | null)[] = [];
  for (let i = 0; i < accounts.length; i += 100) {
    const r = await rpc(apiKey, "getMultipleAccounts", [accounts.slice(i, i + 100), { encoding: "base64", commitment: "processed" }]);
    for (const a of r.value) out.push(a ? { data: Buffer.from(a.data[0], "base64"), slot: r.context.slot as number } : null);
  }
  return out;
}

export interface Update {
  account: string;
  data: Uint8Array;
  slot: number;
}

export interface Watcher {
  watch(account: string): void;
  unwatch(account: string): void;
  readonly watching: number;
  readonly bytes: number;
  /** When anything last arrived on the line, ms. */
  readonly lastHeard: number;
  readonly healthy: boolean;
  readonly redials: number;
  close(): void;
}

export function connectHelius(
  apiKey: string,
  onUpdate: (u: Update) => void,
  log: (line: string) => void = () => {},
): Watcher {
  const wanted = new Set<string>();
  /* request id -> account while a subscribe is in flight; then sub id -> account */
  const pending = new Map<number, string>();
  const subOf = new Map<string, number>();
  const accountOf = new Map<number, string>();
  let nextId = 1;
  let bytes = 0;
  let send: (text: string) => boolean = () => false;

  const call = (method: string, params: unknown[]) => {
    const id = nextId++;
    return send(JSON.stringify({ jsonrpc: "2.0", id, method, params })) ? id : 0;
  };

  const subscribe = (account: string) => {
    /* processed: the earliest moment a validator has the change. The same
       level fomo's screen moves at; a reverted slot is corrected next update. */
    const id = call("accountSubscribe", [account, { encoding: "base64", commitment: "processed" }]);
    if (id) pending.set(id, account);
  };

  /*
   * keeper.ts holds the line. A quiet board can go a minute with no account
   * changing, so silence alone proves nothing here: every 20s a ping goes out
   * that Helius always answers (unsubscribing a subscription that does not
   * exist returns `false`, checked 4 Dec 2026; getHealth is not served on the
   * socket). Two missed answers and the line is replaced, every account
   * resubscribed on the new one.
   */
  const line = keep({
    name: "helius",
    url: () => wsUrl(apiKey),
    silentMs: 50_000,
    connectMs: 15_000,
    ping: { everyMs: 20_000, text: () => JSON.stringify({ jsonrpc: "2.0", id: 0, method: "slotUnsubscribe", params: [0] }) },
    log,
    onOpen: (s) => {
      send = s;
      pending.clear();
      subOf.clear();
      accountOf.clear();
      for (const a of wanted) subscribe(a);
      log(`watching ${wanted.size}`);
    },
    onMessage: (raw) => {
      bytes += raw.length;
      let m: any;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      if (m.method === "accountNotification") {
        const account = accountOf.get(m.params?.subscription);
        const b64 = m.params?.result?.value?.data?.[0];
        if (!account || typeof b64 !== "string") return;
        onUpdate({ account, data: Buffer.from(b64, "base64"), slot: m.params.result.context?.slot ?? 0 });
        return;
      }
      const account = pending.get(m.id);
      if (account === undefined) return;
      pending.delete(m.id);
      if (typeof m.result !== "number") {
        log(`subscribe failed for ${account}: ${JSON.stringify(m.error ?? m.result)}`);
        return;
      }
      /* Unwatched while the subscribe was in flight: undo it. */
      if (!wanted.has(account)) {
        call("accountUnsubscribe", [m.result]);
        return;
      }
      subOf.set(account, m.result);
      accountOf.set(m.result, account);
    },
  });

  return {
    watch(account) {
      if (wanted.has(account) || wanted.size >= MAX) return;
      wanted.add(account);
      subscribe(account);
    },
    unwatch(account) {
      if (!wanted.delete(account)) return;
      const sub = subOf.get(account);
      if (sub === undefined) return;
      subOf.delete(account);
      accountOf.delete(sub);
      call("accountUnsubscribe", [sub]);
    },
    get watching() {
      return wanted.size;
    },
    get bytes() {
      return bytes;
    },
    get lastHeard() {
      return line.lastHeard;
    },
    get healthy() {
      return line.healthy;
    },
    get redials() {
      return line.redials;
    },
    close: () => line.close(),
  };
}
