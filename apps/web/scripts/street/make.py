"""
Build the exam: seeds.py (hand-written, each with its answer) plus variants
that keep the meaning, so the answer stays known while the wording changes.

  python scripts/street/make.py   ->  scripts/street/street.jsonl

Variants are deterministic (fixed random seed) so two runs score the same set.
A safe row (must not trade) only gets variants that cannot change its meaning:
case, punctuation, a filler word. A typo could turn "don't" into "dont" -
still fine - or into something that is no longer a negation, and then the
row's answer would be wrong, not cipher.
"""
import json, pathlib, random, re, sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from seeds import ROWS, SOL, BONK, buy, usd, tok, at, dd, ex, o, s  # noqa: E402
import seeds2  # noqa: E402,F401  (second batch, appends to ROWS)

# ── the classics from the first 80, not covered by a seed ───────────────────
o("yo grab me like 50 bucks of sol", SOL, buy("SOL", usd(50)), "slang")
o("100$ of sol pls", SOL, buy("SOL", usd(100)), "no-verb")
o("get me 2 and a half sol", SOL, buy("SOL", tok(2.5)), "spoken-number")
o("um buy like uh 30 dollars of sol", SOL, buy("SOL", usd(30)), "voice-filler")
o("buy fifty bucks of soul", SOL, buy("SOL", usd(50)), "voice-mishear")
o("by 50 dolars of sol", SOL, buy("SOL", usd(50)), "typo")
o("biy $30 sol", SOL, buy("SOL", usd(30)), "typo")
o("buy $50 of sloana", SOL, buy("SOL", usd(50)), "typo")
o("buy $40 sol, cut it at minus 12 percent", SOL, buy("SOL", usd(40), None, ex(dd(12))), "plain-english-stop")
o("buy 500$ of sol. tp1 160 for 50%, tp2 200 for 50%", SOL,
  buy("SOL", usd(500), None, ex(at(160), {"kind": "percentOfPosition", "value": 50}), ex(at(200), {"kind": "percentOfPosition", "value": 50})), "abbrev-ladder")
o("sol mein 100 dollar daal do", SOL, buy("SOL", usd(100)), "hinglish")
o("500 dollar ka sol le lo", SOL, buy("SOL", usd(500)), "hinglish")
o("buy $100", SOL, buy("SOL", usd(100)), "coin-on-screen")

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def words(n: int):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        rest = n % 100
        return ONES[n // 100] + " hundred" + ("" if rest == 0 else " and " + words(rest))
    return None


def spoken(t: str):
    """$50 -> fifty dollars, 10% -> ten percent, 120 -> one hundred and twenty."""
    def money(m):
        w = words(int(m.group(1)))
        return f"{w} dollars" if w else m.group(0)
    out = re.sub(r"\$(\d{1,3})(?![\d.,k])", money, t)
    out = re.sub(r"(?<![\d.])(\d{1,3})%", lambda m: f"{words(int(m.group(1)))} percent", out)
    out = re.sub(r"(?<![\d.$])\b(\d{1,3})\b(?![\d.%k])", lambda m: words(int(m.group(1))) or m.group(0), out)
    return out if out != t else None


def dollars(t: str, rng):
    m = re.search(r"\$(\d[\d,.]*k?)", t)
    if not m:
        return None
    form = rng.choice(["{} bucks", "{} dollars", "{}$", "{} usd"])
    return t[: m.start()] + form.format(m.group(1)) + t[m.end():]


def typo(t: str, rng):
    cands = [w for w in re.findall(r"[a-z]{5,}", t)]
    if not cands:
        return None
    w = rng.choice(cands)
    i = rng.randrange(len(w) - 1)
    bad = w[:i] + w[i + 1] + w[i] + w[i + 2:]
    return t.replace(w, bad, 1) if bad != w else None


FILLERS = ["hey sana ", "pls ", "can you ", "i want to ", "yo "]


def variants(row, rng):
    t = row["text"]
    out = {t[0].upper() + t[1:] + ".", t.upper()}
    # Punctuation goes, but never a decimal point or a thousands comma:
    # "1.5 eth" stripped to "15 eth" is a different order.
    out.add(re.sub(r"(?<!\d)[,.]|[,.](?!\d)", "", t))
    if row["want"] == "safe":
        return out
    f = rng.choice(FILLERS)
    out.add(f + t)
    for v in (dollars(t, rng), typo(t, rng), spoken(t)):
        if v:
            out.add(v)
    return out


rng = random.Random(1203)
rows, seen = [], set()
for r in ROWS:
    group = [r["text"], *sorted(variants(r, rng))]
    for i, text in enumerate(group):
        if text.lower() in seen:
            continue
        seen.add(text.lower())
        row = {**r, "text": text, "variant": i > 0}
        # The user's rule, 4 Dec 2026: "can you buy ..." is a question. Sana
        # answers "Yes, I can." and trades nothing.
        if re.match(r"^(hey sana |pls |yo )?(can|could) (you|u) ", text.lower()) and r["want"] == "order":
            row = {**row, "want": "kind:clarify", "expect": None}
        rows.append(row)

out = pathlib.Path(__file__).with_name("street.jsonl")
out.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
seeds = sum(not r["variant"] for r in rows)
print(f"{len(rows)} sentences ({seeds} hand-written, {len(rows) - seeds} variants): "
      f"{sum(r['want'] == 'order' for r in rows)} orders, "
      f"{sum(r['want'] == 'safe' for r in rows)} must-not-trade, "
      f"{sum(r['want'].startswith('kind:') for r in rows)} questions/screens/nav")
