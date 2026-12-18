/**
 * THE CHARACTERS A PHONE OR A PASTE PUTS IN, WRITTEN THE PLAIN WAY.
 *
 * Every rule in the compiler is written against the keys of a desktop
 * keyboard. A phone does not type those. Found 19 Dec 2026, each through the
 * whole reading path:
 *
 *   "don’t sell my sol"        the iPhone's curly apostrophe: the "you said
 *                              not to" guard never saw a "don't", and the
 *                              whole position was sold
 *   "stop at −10%", "at 2×"    the real minus and times signs: the level was
 *                              unreadable and the order refused
 *   "½ of my sol", "＄100"     read as no size at all
 *
 * Form only, never meaning (the rule in normalise.ts). Run first, by
 * everything that looks at what was said: normaliseSpeech, the guards that
 * read the raw sentence, and the copy the model is shown.
 */
const VULGAR: Record<string, string> = { "½": "half", "⅓": "a third", "¼": "a quarter", "⅔": "66.67%", "¾": "75%" };

export function plainCharacters(raw: string): string {
  let t = raw
    /* "2½ sol" is 2.5, before ½ alone becomes the word "half". */
    .replace(/(\d)\s*([½¼¾])/g, (_, d: string, f: string) => `${d}${{ "½": ".5", "¼": ".25", "¾": ".75" }[f]}`)
    .replace(/[½⅓¼⅔¾]/g, (f) => ` ${VULGAR[f]} `);
  /* Full-width ＄１００％ and the like become their ordinary forms. */
  t = t.normalize("NFKC");
  return (
    t
      .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD\uFE0E\uFE0F\u202A-\u202E]/g, "")
      .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\r\n\t]+/g, " ")
      .replace(/[‘’‛ʼ′`´]/g, "'")
      .replace(/[“”„‟″«»]/g, '"')
      .replace(/[×✕✖✗⨯]/g, "x")
      .replace(/÷/g, "/")
      /* The real minus sign is always a minus. A dash hard against a number
         ("stop at –10%") is one too; any other dash is a pause, which a comma
         already means ("take profit — 2x"). A dash between two numbers
         ("$100–$200") is a range and stays a dash, so nothing reads it as one
         number. */
      .replace(/−/g, "-")
      .replace(/(\d)\s*[–—‒―]\s*(?=\$?\d)/g, "$1-")
      .replace(/(^|\s)[–—‒―](?=\$?\d)/g, "$1-")
      .replace(/\s*[–—―]\s*/g, ", ")
      .replace(/[−‒‐‑]/g, "-")
      .replace(/…|\.{2,}/g, ", ")
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
  );
}
