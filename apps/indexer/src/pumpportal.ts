import { parse, type FeedEvent } from "./launches.ts";
import { keep } from "./keeper.ts";

/**
 * One connection to PumpPortal's free feed: every new Pump.fun token and
 * every graduation, the moment they happen.
 *
 * ONE CONNECTION, EVER. PumpPortal times out clients that open several and
 * the ban lasts an hour (their FAQ). keeper.ts holds that rule, and the rest:
 * a dial stuck past 15s, or an open line silent for two minutes, is dropped
 * and redialled. Pump.fun launches several tokens a minute, so two minutes
 * with nothing at all means the line is dead, not the market quiet.
 *
 * Only the two FREE subscriptions are used. Trade streams cost 0.01 SOL per
 * 10,000 trades and need a funded key; nothing here can turn them on.
 */
const URL = "wss://pumpportal.fun/api/data";

export interface FeedHandle {
  /** When anything last arrived on the line, ms. */
  readonly lastHeard: number;
  /** When the last launch arrived, ms (0 = none since start). */
  readonly lastLaunch: number;
  readonly healthy: boolean;
  readonly redials: number;
  close(): void;
}

export function connectLaunches(
  onEvent: (e: FeedEvent) => void,
  log: (line: string) => void = () => {},
): FeedHandle {
  let lastLaunch = 0;
  const line = keep({
    name: "launches",
    url: URL,
    silentMs: 120_000,
    connectMs: 15_000,
    log,
    onOpen: (send) => {
      send(JSON.stringify({ method: "subscribeNewToken" }));
      send(JSON.stringify({ method: "subscribeMigration" }));
    },
    onMessage: (text) => {
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        return;
      }
      const e = parse(data);
      if (!e) return;
      if (e.kind === "launch") lastLaunch = Date.now();
      onEvent(e);
    },
  });
  return {
    get lastHeard() {
      return line.lastHeard;
    },
    get lastLaunch() {
      return lastLaunch;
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
