import { namesToken } from "../../market/markets.ts";

/**
 * "THIS", "IT", "THAT" AND "THIS COIN" ARE THE COIN ON SCREEN.
 *
 * The grammar keeps the word the person used, so "buy $50 of this" arrives
 * with token "this" — and Sana's coin check looked "this" up as a ticker and
 * answered 'I don't know "this"'. The model writes the open coin's name
 * instead, so this only failed when the grammar answered alone, which is
 * exactly when the model is down (street exam, 4 Dec 2026: 9 refusals).
 */
export function namesOpenCoin(token: string | null | undefined, market: string, openName?: string): boolean {
  const t = (token ?? "").trim().toLowerCase();
  if (/^(this|it|that|this coin|this one|this token)$/.test(t)) return true;
  return namesToken(t, market, openName);
}
