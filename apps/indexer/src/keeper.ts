/**
 * ONE WEBSOCKET THAT STAYS UP. Every feed the relay reads (PumpPortal's
 * launches, Helius's accounts, Binance's SOL price) goes through this, so the
 * rules that keep a line alive are written once and tested once.
 *
 * WHY. 3 Dec 2026, 06:49 UTC: PumpPortal's socket closed, the reconnect hung
 * in CONNECTING, never opened and never closed, and the relay served a launch
 * list that froze for 34 hours with no error anywhere. A socket can die in
 * three ways, and only the first announces itself:
 *
 *   closed          onclose fires                 -> dial again, backing off
 *   stuck dialling  CONNECTING past connectMs     -> drop it, dial again
 *   silent          open, but nothing past silentMs -> drop it, dial again
 *
 * ONE SOCKET, EVER. PumpPortal bans a client that holds several for an hour.
 * A socket being replaced has every handler detached BEFORE it is closed, so
 * a late onclose from it can never dial a second line.
 *
 * BACKOFF RESETS ON A MESSAGE, NOT ON OPEN. A server that accepts and then
 * drops at once would otherwise be redialled every second forever — the
 * pattern that earns the ban.
 */

export interface KeeperOptions {
  name: string;
  /** Read on every dial, so a line can move to another endpoint. */
  url: string | (() => string);
  /** Called on every open: subscribe here (a new socket knows nothing). */
  onOpen: (send: (text: string) => boolean) => void;
  onMessage: (text: string) => void;
  /** Open, and not one message for this long: the line is dead. */
  silentMs: number;
  /** Still dialling after this long: the dial is dead. */
  connectMs?: number;
  /** For feeds that stay quiet when nothing happens: something to send that gets an answer. */
  ping?: { everyMs: number; text: () => string };
  log?: (line: string) => void;
  /* Seams for the tests. */
  WebSocketImpl?: typeof WebSocket;
  now?: () => number;
  checkEveryMs?: number;
}

export interface Keeper {
  send(text: string): boolean;
  /** When the last message arrived, ms (0 = never). */
  readonly lastHeard: number;
  /** Open, and heard from inside silentMs. */
  readonly healthy: boolean;
  /** Lines replaced since start, by any of the three causes. */
  readonly redials: number;
  /** Run the checks now (the timer runs them every checkEveryMs). */
  check(): void;
  close(): void;
}

const OPEN = 1;
const CONNECTING = 0;

export function keep(o: KeeperOptions): Keeper {
  const WS = o.WebSocketImpl ?? WebSocket;
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const connectMs = o.connectMs ?? 15_000;

  let ws: WebSocket | null = null;
  let dialledAt = 0;
  let lastHeard = 0;
  let lastPing = 0;
  let backoff = 1_000;
  let redials = 0;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const send = (text: string) => {
    if (!ws || ws.readyState !== OPEN) return false;
    try {
      ws.send(text);
      return true;
    } catch {
      return false;
    }
  };

  /** Detach first, then close: the old socket can say nothing more. */
  const drop = (sock: WebSocket) => {
    sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
    try {
      sock.close();
    } catch {
      /* already gone */
    }
    if (ws === sock) ws = null;
  };

  const later = (why: string) => {
    if (closed || retry) return;
    redials++;
    log(`${why}; dialling again in ${backoff / 1000}s`);
    retry = setTimeout(() => {
      retry = null;
      dial();
    }, backoff);
    backoff = Math.min(backoff * 2, 30_000);
  };

  const dial = () => {
    if (closed || ws) return;
    let sock: WebSocket;
    try {
      sock = new WS(typeof o.url === "function" ? o.url() : o.url);
    } catch (e) {
      later(`could not dial (${(e as Error).message})`);
      return;
    }
    ws = sock;
    dialledAt = now();
    sock.onopen = () => {
      /* Silence is measured from the open, not from the last socket. */
      lastHeard = Math.max(lastHeard, now());
      lastPing = now();
      log("connected");
      o.onOpen(send);
    };
    sock.onmessage = (m) => {
      lastHeard = now();
      backoff = 1_000;
      try {
        o.onMessage(String(m.data));
      } catch (e) {
        /* A bad message must not take the line down with it. */
        log(`message handler threw: ${(e as Error).message}`);
      }
    };
    sock.onclose = (ev) => {
      if (ws !== sock) return;
      ws = null;
      later(`closed (${ev.code})`);
    };
    sock.onerror = () => {
      /* onclose follows and is the one place that redials. */
    };
  };

  const check = () => {
    if (closed) return;
    const sock = ws;
    const t = now();
    if (!sock) return; // a redial is already scheduled
    if (sock.readyState === CONNECTING && t - dialledAt > connectMs) {
      drop(sock);
      later(`stuck dialling for ${Math.round((t - dialledAt) / 1000)}s`);
      return;
    }
    if (sock.readyState === OPEN) {
      if (t - Math.max(lastHeard, dialledAt) > o.silentMs) {
        drop(sock);
        later(`silent for ${Math.round((t - Math.max(lastHeard, dialledAt)) / 1000)}s`);
        return;
      }
      if (o.ping && t - lastPing >= o.ping.everyMs) {
        lastPing = t;
        send(o.ping.text());
      }
      return;
    }
    /* CLOSING or CLOSED without onclose having run: treat as closed. */
    if (t - dialledAt > connectMs) {
      drop(sock);
      later("lost without a close");
    }
  };

  const timer = setInterval(check, o.checkEveryMs ?? 5_000);
  (timer as { unref?: () => void }).unref?.();
  dial();

  return {
    send,
    get lastHeard() {
      return lastHeard;
    },
    get healthy() {
      return !!ws && ws.readyState === OPEN && now() - lastHeard <= o.silentMs;
    },
    get redials() {
      return redials;
    },
    check,
    close() {
      closed = true;
      clearInterval(timer);
      if (retry) clearTimeout(retry);
      if (ws) drop(ws);
    },
  };
}
