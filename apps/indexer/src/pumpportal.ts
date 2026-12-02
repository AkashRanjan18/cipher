import { parse, type FeedEvent } from "./launches.ts";

/**
 * One connection to PumpPortal's free feed: every new Pump.fun token and
 * every graduation, the moment they happen.
 *
 * ONE CONNECTION, EVER. PumpPortal times out clients that open several and
 * the ban lasts an hour (their FAQ). So this never opens a second socket
 * while one is alive, and reconnects slowly: 1s, doubling, capped at 30s.
 *
 * Only the two FREE subscriptions are used. Trade streams cost 0.01 SOL per
 * 10,000 trades and need a funded key; nothing here can turn them on.
 */
const URL = "wss://pumpportal.fun/api/data";

export interface FeedHandle {
  close(): void;
}

export function connectLaunches(
  onEvent: (e: FeedEvent) => void,
  log: (line: string) => void = () => {},
): FeedHandle {
  let ws: WebSocket | null = null;
  let backoff = 1000;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    if (closed || ws) return;
    const sock = new WebSocket(URL);
    ws = sock;

    sock.onopen = () => {
      backoff = 1000;
      sock.send(JSON.stringify({ method: "subscribeNewToken" }));
      sock.send(JSON.stringify({ method: "subscribeMigration" }));
      log("connected");
    };

    sock.onmessage = (msg) => {
      let data: unknown;
      try {
        data = JSON.parse(String(msg.data));
      } catch {
        return;
      }
      const e = parse(data);
      if (e) onEvent(e);
    };

    /*
     * Every way a socket ends comes through onclose, errors included, so the
     * reconnect lives here and only here. Two paths that both reconnect is
     * how a client ends up with two sockets and an hour's ban.
     */
    sock.onclose = (ev) => {
      if (ws === sock) ws = null;
      if (closed) return;
      log(`closed (${ev.code}); retrying in ${backoff / 1000}s`);
      timer = setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, 30_000);
    };
    sock.onerror = () => {
      /* onclose follows and handles it. */
    };
  };

  open();
  return {
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
  };
}
