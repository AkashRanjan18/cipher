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
 * NEIGHBOURING LETTERS SWAPPED IN THE NAME OF THE COIN ON SCREEN. "buy $25 of actboy"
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
  /* In a name of six letters or more, one letter typed up to two places
     early or late ("lsoana" for SOLANA, street exam, 4 Dec 2026), or two
     separate neighbour swaps. Same letters either way: nothing added,
     nothing changed. */
  if (o.length >= 6 && diff.length === 3 && movedTwo(word, o)) return true;
  const swaps = diff.length / 2;
  if (!(swaps === 1 || (swaps === 2 && o.length >= 6))) return false;
  for (let k = 0; k < diff.length; k += 2) {
    const [a, b] = [diff[k], diff[k + 1]];
    if (b !== a + 1 || word[a] !== o[b] || word[b] !== o[a]) return false;
  }
  return true;
}

/** One letter of `o` moved exactly two places gives `word`. */
function movedTwo(word: string, o: string): boolean {
  for (let i = 0; i < o.length; i++) {
    const rest = o.slice(0, i) + o.slice(i + 1);
    for (const j of [i - 2, i + 2]) {
      if (j < 0 || j > rest.length) continue;
      if (rest.slice(0, j) + o[i] + rest.slice(j) === word) return true;
    }
  }
  return false;
}

/** The sentence with a swapped-letter slip of the open coin's name written correctly. */
export function spellOpenCoin(text: string, open: string | null | undefined): string {
  const o = (open ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (o.length < 5) return text;
  return text.replace(/[a-z][a-z0-9]{4,}/g, (w) => (misspeltOpenCoin(w, o) ? o : w));
}
