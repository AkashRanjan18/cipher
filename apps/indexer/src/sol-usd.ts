/**
 * SOL in dollars, live. Every memecoin price is measured in SOL on chain;
 * the screen shows dollars, so this is the one number every price is
 * multiplied by.
 *
 * Binance's public stream, once a second: the source cipher's web app
 * already uses for SOL. The data-api mirror answers the first read when the
 * main host is blocked, as it is from some networks.
 */
export interface SolUsd {
  readonly usd: number | null;
  close(): void;
}

export function connectSolUsd(log: (l: string) => void = () => {}): SolUsd {
  let usd: number | null = null;
  let ws: WebSocket | null = null;
  let closed = false;
  let backoff = 1000;

  void (async () => {
    for (const host of ["https://api.binance.com", "https://data-api.binance.vision"]) {
      try {
        const r = await fetch(`${host}/api/v3/ticker/price?symbol=SOLUSDT`);
        const j: any = await r.json();
        if (Number(j.price) > 0) { usd ??= Number(j.price); return; }
      } catch { /* try the next host */ }
    }
  })();

  const open = () => {
    if (closed || ws) return;
    const sock = new WebSocket("wss://data-stream.binance.vision/ws/solusdt@miniTicker");
    ws = sock;
    sock.onopen = () => { backoff = 1000; };
    sock.onmessage = (m) => {
      try {
        const p = Number(JSON.parse(String(m.data)).c);
        if (p > 0) usd = p;
      } catch { /* ignore */ }
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      if (closed) return;
      log(`SOL/USD stream closed; retrying in ${backoff / 1000}s`);
      setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, 30_000);
    };
    sock.onerror = () => {};
  };
  open();

  return {
    get usd() { return usd; },
    close() { closed = true; ws?.close(); },
  };
}
