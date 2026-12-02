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
const MAX = 900; // Helius allows 1,000 subscriptions on one socket

/** One ordinary question to Helius (a "read"): 1 credit. */
export async function rpc<T = any>(apiKey: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${apiKey}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j: any = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result as T;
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
  close(): void;
}

export function connectHelius(
  apiKey: string,
  onUpdate: (u: Update) => void,
  log: (line: string) => void = () => {},
): Watcher {
  const url = `wss://mainnet.helius-rpc.com/?api-key=${apiKey}`;
  const wanted = new Set<string>();
  /* request id -> account while a subscribe is in flight; then sub id -> account */
  const pending = new Map<number, string>();
  const subOf = new Map<string, number>();
  const accountOf = new Map<number, string>();
  let ws: WebSocket | null = null;
  let nextId = 1;
  let backoff = 1000;
  let closed = false;
  let bytes = 0;
  let ping: ReturnType<typeof setInterval> | null = null;

  const send = (method: string, params: unknown[]) => {
    if (ws?.readyState !== WebSocket.OPEN) return 0;
    const id = nextId++;
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    return id;
  };

  const subscribe = (account: string) => {
    /* processed: the earliest moment a validator has the change. The same
       level fomo's screen moves at; a reverted slot is corrected next update. */
    const id = send("accountSubscribe", [account, { encoding: "base64", commitment: "processed" }]);
    if (id) pending.set(id, account);
  };

  const open = () => {
    if (closed || ws) return;
    const sock = new WebSocket(url);
    ws = sock;

    sock.onopen = () => {
      backoff = 1000;
      pending.clear();
      subOf.clear();
      accountOf.clear();
      for (const a of wanted) subscribe(a);
      /* Helius drops a socket that is silent for ten minutes. */
      ping = setInterval(() => send("getHealth", []), 30_000);
      log(`connected, watching ${wanted.size}`);
    };

    sock.onmessage = (msg) => {
      const raw = String(msg.data);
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
        send("accountUnsubscribe", [m.result]);
        return;
      }
      subOf.set(account, m.result);
      accountOf.set(m.result, account);
    };

    /* As in pumpportal.ts: the only place that reconnects. */
    sock.onclose = (ev) => {
      if (ws === sock) ws = null;
      if (ping) clearInterval(ping);
      ping = null;
      if (closed) return;
      log(`closed (${ev.code}); retrying in ${backoff / 1000}s`);
      setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, 30_000);
    };
    sock.onerror = () => {};
  };

  open();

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
      send("accountUnsubscribe", [sub]);
    },
    get watching() {
      return wanted.size;
    },
    get bytes() {
      return bytes;
    },
    close() {
      closed = true;
      if (ping) clearInterval(ping);
      ws?.close();
    },
  };
}
