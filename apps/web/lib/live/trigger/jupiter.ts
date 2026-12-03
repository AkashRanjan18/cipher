/**
 * Jupiter Trigger V2, from the server: the API key stays here.
 *
 * The person's Jupiter session (a JWT, from signing a challenge with their
 * own wallet) is passed through, never stored. Each call is one request;
 * the route decides who may make it. See plan.ts for why Jupiter holds the
 * resting orders and what that costs.
 *
 * Verified 3 Dec 2026 against the live API with a throwaway wallet:
 * challenge, verify, vault register, history and deposit craft all answer
 * as documented; a deposit under $10 is refused by name; an unfunded
 * deposit makes create answer 500 "Deposit confirmation timed out", which
 * is NOT a refusal: the docs say it finalises on its own, so that answer
 * is reported as unknown and the order list is the truth.
 */

const BASE = "https://api.jup.ag/trigger/v2";

export interface JupAnswer {
  status: number;
  body: Record<string, unknown>;
}

export async function jup(
  method: "GET" | "POST" | "PATCH",
  path: string,
  opts: { body?: unknown; jwt?: string | null } = {},
): Promise<JupAnswer> {
  const key = process.env.JUPITER_API_KEY;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (key) headers["x-api-key"] = key;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.jwt) headers.Authorization = `Bearer ${opts.jwt}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    /* an empty or non-JSON answer is still an answer with a status */
  }
  return { status: res.status, body };
}

/** Jupiter's own words for a failure, or a fallback. */
export function why(a: JupAnswer, fallback: string): string {
  const e = a.body.error ?? a.body.message;
  return typeof e === "string" && e.length > 0 ? e.slice(0, 200) : fallback;
}
