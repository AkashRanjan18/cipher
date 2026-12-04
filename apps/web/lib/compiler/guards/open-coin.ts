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
  if (misspeltOpenCoin(t, openName ?? market)) return true;
  return namesToken(t, market, openName);
}

/**
 * TWO LETTERS SWAPPED IN THE NAME OF THE COIN ON SCREEN. "buy $25 of actboy"
 * with CATBOY open is CATBOY: the person is looking at it. Only a swap of
 * neighbouring letters — the commonest typing slip — and never one changed
 * letter, because two real coins are often one letter apart (SCREAM and
 * STREAM) and buying the wrong one is the worst thing Sana can do. Five
 * letters or more; any other coin misspelt is still never guessed.
 */
export function misspeltOpenCoin(word: string, open: string | null | undefined): boolean {
  const o = (open ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (word.length < 5 || word.length !== o.length || word === o) return false;
  const diff: number[] = [];
  for (let i = 0; i < o.length; i++) if (word[i] !== o[i]) diff.push(i);
  return diff.length === 2 && diff[1] === diff[0] + 1 && word[diff[0]] === o[diff[1]] && word[diff[1]] === o[diff[0]];
}

/** The sentence with a swapped-letter slip of the open coin's name written correctly. */
export function spellOpenCoin(text: string, open: string | null | undefined): string {
  const o = (open ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (o.length < 5) return text;
  return text.replace(/[a-z][a-z0-9]{4,}/g, (w) => (misspeltOpenCoin(w, o) ? o : w));
}
