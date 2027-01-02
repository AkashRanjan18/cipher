import * as grpc from "@grpc/grpc-js";
import * as loader from "@grpc/proto-loader";
import { fileURLToPath } from "node:url";
import { b58 as encode, b58decode } from "./b58.ts";
import { WATCHED_PROGRAMS } from "./programs.ts";
import type { RawTx, RawBalance } from "./swaps.ts";

/**
 * THE WHOLE-CHAIN STREAM (3 Jan 2027): every successful transaction that
 * touches a launchpad or exchange in programs.ts, pushed by the provider's
 * Yellowstone gRPC endpoint at processed commitment, the moment a validator
 * has executed it.
 *
 * Why @grpc/grpc-js and not the provider's official client: the official
 * one ships a native binary for x86 and Mac only, and Oracle's free 4-core
 * machine is ARM. This is plain JavaScript and runs anywhere. The message
 * definitions in ./proto are Yellowstone's own, unmodified (Apache-2.0).
 *
 * Configured by two variables, nothing else:
 *   GRPC_URL    e.g. https://solana-mainnet.core.chainstack.com:443 (or host:port)
 *   GRPC_TOKEN  the x-token the provider issues
 *
 * cipher: a reconnect loses what landed while disconnected (usually a second
 * or two). The upgrade is from_slot on resubscribe, which the provider
 * replays from a short buffer.
 */

const PROTO = fileURLToPath(new URL("./proto/geyser.proto", import.meta.url));
const def = loader.loadSync(PROTO, { keepCase: false, longs: Number, enums: Number, defaults: true, oneofs: true });
/* Replies are decoded with the lean subset (see proto/lean.proto): the full
   types spent ~2 ms a transaction building fields nothing reads. Requests
   keep the full definition. */
const LEAN = fileURLToPath(new URL("./proto/lean.proto", import.meta.url));
const lean = loader.loadSync(LEAN, { keepCase: false, longs: Number, enums: Number, defaults: false, oneofs: false });
const service = (def as any)["geyser.Geyser"];
const leanDecode = (lean as any)["cipherlean.Update"].deserialize as (buf: Buffer) => any;
const subscribe = { ...service.Subscribe, responseDeserialize: leanDecode };
const Geyser = grpc.makeGenericClientConstructor({ ...service, Subscribe: subscribe }, "Geyser") as unknown as typeof grpc.Client;

const PROCESSED = 0;
const PING_MS = 10_000;
/** No message at all for this long means the stream is dead even if the socket is not. */
const SILENT_MS = 20_000;

export interface StreamStats {
  connected: boolean;
  /** Transactions handed on since start, and in the last full second. */
  total: number;
  perSecond: number;
  lastSlot: number;
  lastAt: number;
  reconnects: number;
  lastError: string | null;
}

/* Bytes from the wire become base58 only here, once. */
const b58 = (b: Uint8Array | undefined) => (b && b.length ? encode(b) : "");

function balances(list: any[] | undefined): RawBalance[] {
  return (list ?? []).map((b) => ({
    accountIndex: b.accountIndex,
    mint: b.mint,
    owner: b.owner || undefined,
    uiTokenAmount: { amount: b.uiTokenAmount?.amount ?? "0", decimals: b.uiTokenAmount?.decimals ?? 0 },
  }));
}

/** One SubscribeUpdateTransaction, as the swap reader wants it. Exported for tests. */
export function toRawTx(update: any): RawTx | null {
  const info = update?.transaction;
  const meta = info?.meta;
  const msg = info?.transaction?.message;
  if (!info || !meta || !msg || info.isVote) return null;
  if (meta.err && meta.err.err && meta.err.err.length) return null;
  const keys: Uint8Array[] = [...(msg.accountKeys ?? []), ...(meta.loadedWritableAddresses ?? []), ...(meta.loadedReadonlyAddresses ?? [])];
  if (!keys.length) return null;
  return {
    signature: b58(info.signature),
    slot: Number(update.slot),
    /* Only the fee payer as text: the reader needs the others rarely (a
       curve's own lamports), so it finds them by bytes through findKey. */
    accountKeys: [b58(keys[0])],
    findKey: (address: string) => {
      const want = b58decode(address);
      if (!want) return -1;
      return keys.findIndex((k) => k.length === want.length && Buffer.from(k.buffer, k.byteOffset, k.length).equals(want));
    },
    preBalances: (meta.preBalances ?? []).map(Number),
    postBalances: (meta.postBalances ?? []).map(Number),
    preTokenBalances: balances(meta.preTokenBalances),
    postTokenBalances: balances(meta.postTokenBalances),
    logMessages: meta.logMessagesNone ? null : meta.logMessages ?? [],
  };
}

function target(url: string): { address: string; secure: boolean } {
  const secure = !url.startsWith("http://");
  const bare = url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return { address: bare.includes(":") ? bare : `${bare}:${secure ? 443 : 80}`, secure };
}

export function connectStream(url: string, token: string, onTx: (tx: RawTx) => void, log: (l: string) => void): { stats: StreamStats; close: () => void } {
  const stats: StreamStats = { connected: false, total: 0, perSecond: 0, lastSlot: 0, lastAt: 0, reconnects: 0, lastError: null };
  const { address, secure } = target(url);
  const creds = secure ? grpc.credentials.createSsl() : grpc.credentials.createInsecure();
  const client = new Geyser(address, creds, {
    "grpc.max_receive_message_length": 64 * 1024 * 1024,
    /* Measured 3 Jan 2027: the provider's server is ~190 ms from Oracle
       Hyderabad, and HTTP/2's default 64 KB in flight caps a stream at
       64 KB / 0.19 s, about 60 transactions a second against ~150 arriving:
       it fell a minute behind per minute with the processor idle. */
    "grpc-node.flow_control_window": 16 * 1024 * 1024,
    "grpc.keepalive_time_ms": 15_000,
    "grpc.keepalive_timeout_ms": 5_000,
    "grpc.keepalive_permit_without_calls": 1,
  });
  const md = new grpc.Metadata();
  if (token) md.set("x-token", token);

  let closed = false;
  let call: grpc.ClientDuplexStream<any, any> | null = null;
  let backoff = 1_000;
  let pingId = 0;
  let thisSecond = 0;
  let lastMessage = Date.now();

  const request = {
    transactions: { cipher: { vote: false, failed: false, accountInclude: WATCHED_PROGRAMS, accountExclude: [], accountRequired: [] } },
    accounts: {}, slots: {}, transactionsStatus: {}, blocks: {}, blocksMeta: {}, entry: {}, accountsDataSlice: [],
    commitment: PROCESSED,
  };

  const open = () => {
    if (closed) return;
    const c = (client as any).subscribe(md) as grpc.ClientDuplexStream<any, any>;
    call = c;
    lastMessage = Date.now();
    c.on("data", (u: any) => {
      lastMessage = Date.now();
      if (!stats.connected) {
        stats.connected = true;
        backoff = 1_000;
        log("connected");
      }
      if (u.ping) return; // the server's keep-alive; our own ping below answers it
      if (!u.transaction) return;
      let tx: RawTx | null = null;
      try {
        tx = toRawTx(u.transaction);
      } catch (e) {
        stats.lastError = `decode: ${(e as Error).message}`;
      }
      if (!tx) return;
      stats.total++;
      thisSecond++;
      stats.lastSlot = Math.max(stats.lastSlot, tx.slot);
      stats.lastAt = Date.now();
      try {
        onTx(tx);
      } catch (e) {
        stats.lastError = `handler: ${(e as Error).message}`;
      }
    });
    const retry = (why: string) => {
      if (call !== c) return; // already replaced
      call = null;
      stats.connected = false;
      stats.lastError = why;
      if (closed) return;
      stats.reconnects++;
      log(`disconnected (${why}); retrying in ${backoff / 1000}s`);
      setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, 30_000);
    };
    c.on("error", (e: Error) => retry(e.message.slice(0, 160)));
    c.on("end", () => retry("ended by server"));
    c.write(request, (e: Error | null | undefined) => e && retry(`subscribe: ${e.message}`));
  };

  const tick = setInterval(() => {
    stats.perSecond = thisSecond;
    thisSecond = 0;
  }, 1_000);
  const ping = setInterval(() => {
    if (!call) return;
    if (Date.now() - lastMessage > SILENT_MS) {
      const c = call;
      c.cancel(); // fires "error" -> retry
      return;
    }
    call.write({ ping: { id: ++pingId } });
  }, PING_MS);

  open();
  return {
    stats,
    close: () => {
      closed = true;
      clearInterval(tick);
      clearInterval(ping);
      call?.cancel();
      client.close();
    },
  };
}
