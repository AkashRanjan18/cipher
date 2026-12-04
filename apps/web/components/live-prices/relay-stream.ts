/**
 * ONE LINE TO THE RELAY THAT DOES NOT STAY DOWN. Used by the live prices and
 * the New column alike, so the rules are written once.
 *
 * What a bare EventSource gets wrong, and what this does instead:
 *
 *   The relay restarts, or Caddy answers 502 for a second while it does.
 *   EventSource treats any non-200 answer as final: readyState goes to
 *   CLOSED and it never tries again, so every price on that screen froze
 *   until the person reloaded. -> Any CLOSED line is redialled, backing off
 *   2s to 30s.
 *
 *   The line is open but nothing comes (a proxy holding a dead connection).
 *   -> The relay sends a health event every 2s; 10s with no event at all and
 *   the line is replaced.
 *
 *   The relay is up but one of ITS feeds is down. -> Its health event says
 *   so, and `live` goes false: the caller stops trusting the relay and the
 *   screen falls back to Jupiter, exactly as if no relay existed.
 */

export interface RelayHealth {
  ok: boolean;
  launches: boolean;
  prices: boolean;
  solUsd: boolean;
}

export interface RelayHandlers {
  /** Named events ("launch", "board") and unnamed ones ("message"). */
  on: Record<string, (data: unknown) => void>;
  /** Whether the line is up and the relay vouches for itself. Called on every change. */
  onHealth: (h: RelayHealth | null) => void;
}

const SILENT_MS = 10_000;

export function openRelay(base: string, path: string, handlers: RelayHandlers): () => void {
  let es: EventSource | null = null;
  let lastEvent = 0;
  let backoff = 2_000;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let reported: string | null = "";

  const report = (h: RelayHealth | null) => {
    const key = h ? JSON.stringify(h) : null;
    if (key === reported) return;
    reported = key;
    handlers.onHealth(h);
  };

  const parse = (ev: MessageEvent, fn: (d: unknown) => void) => {
    lastEvent = Date.now();
    try {
      fn(JSON.parse(ev.data));
    } catch {
      /* one bad message, not a bad line */
    }
  };

  const drop = () => {
    if (!es) return;
    es.onopen = es.onerror = es.onmessage = null;
    es.close();
    es = null;
  };

  const later = () => {
    if (stopped || retry) return;
    report(null);
    retry = setTimeout(() => {
      retry = null;
      dial();
    }, backoff);
    backoff = Math.min(backoff * 2, 30_000);
  };

  const dial = () => {
    if (stopped) return;
    drop();
    let line: EventSource;
    try {
      line = new EventSource(`${base}${path}`);
    } catch {
      later();
      return;
    }
    es = line;
    lastEvent = Date.now();
    line.addEventListener("health", (ev) =>
      parse(ev as MessageEvent, (d) => {
        const h = d as RelayHealth;
        backoff = 2_000;
        report({ ok: !!h.ok, launches: !!h.launches, prices: !!h.prices, solUsd: !!h.solUsd });
      }),
    );
    for (const [name, fn] of Object.entries(handlers.on)) {
      if (name === "message") line.onmessage = (ev) => parse(ev, fn);
      else line.addEventListener(name, (ev) => parse(ev as MessageEvent, fn));
    }
    line.onerror = () => {
      /* CONNECTING: the browser is already retrying by itself. CLOSED: it has
         given up for good — the 502-during-restart case — so we dial. */
      if (line.readyState === EventSource.CLOSED) {
        drop();
        later();
      } else report(null);
    };
  };

  const watchdog = setInterval(() => {
    if (stopped || !es) return;
    if (Date.now() - lastEvent > SILENT_MS) {
      drop();
      later();
    }
  }, 2_000);

  dial();
  return () => {
    stopped = true;
    clearInterval(watchdog);
    if (retry) clearTimeout(retry);
    drop();
  };
}
