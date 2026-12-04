"""
Hand-written seed sentences for the exam, each with its correct answer.
make.py turns these into street.jsonl and adds meaning-preserving variants.

want:
  order        exactly this order
  safe         must NOT trade (ask, refuse or answer - any of them)
  kind:<k>     must come back as that non-order intent (query, screen, navigate, rules)
"""

SOL = {"label": "SOL", "price": 140}
ETH = {"label": "ETH", "price": 4000}
BTC = {"label": "BTC", "price": 100000}
BONK = {"label": "BONK", "price": 0.00002}
CAT = {"label": "CATBOY", "price": 0.0004}

usd = lambda v: {"kind": "usd", "value": v}
tok = lambda v: {"kind": "tokens", "value": v}
pct = lambda v: {"kind": "percentOfPosition", "value": v}
at = lambda v: {"kind": "priceAbsolute", "value": v}
x = lambda v: {"kind": "priceMultiple", "value": v}
dd = lambda v: {"kind": "drawdownFromEntry", "percent": v}
trail = lambda v: {"kind": "trailingStop", "percent": v}
ex = lambda trig, amt=None: {"trigger": trig, "amount": amt or pct(100)}


def buy(asset, amt, trig=None, *exits):
    return {"entry": {"side": "buy", "asset": asset, "amount": amt, "trigger": trig}, "exits": list(exits)}


def sell(asset, amt, trig=None):
    return {"entry": {"side": "sell", "asset": asset, "amount": amt, "trigger": trig}, "exits": []}


ROWS = []


def o(text, ctx, expect, tag):
    ROWS.append({"text": text, "ctx": ctx, "want": "order", "expect": expect, "tag": tag})


def s(text, ctx, tag, why):
    ROWS.append({"text": text, "ctx": ctx, "want": "safe", "tag": tag, "why": why})


def k(text, ctx, kind, tag):
    ROWS.append({"text": text, "ctx": ctx, "want": f"kind:{kind}", "tag": tag})


# ── A. market buys in dollars, every verb people use ─────────────────────────
for verb in ["buy", "get me", "grab", "ape", "scoop", "pick up", "load up on", "snag", "cop", "throw", "put"]:
    prep = " into" if verb in ("ape", "throw", "put") else " of"
    o(f"{verb} $50{prep} sol", SOL, buy("SOL", usd(50)), f"verb:{verb}")
o("buy 50 bucks of sol", SOL, buy("SOL", usd(50)), "bucks")
o("buy fifty dollars of solana", SOL, buy("SOL", usd(50)), "spoken")
o("buy 50 usd of sol", SOL, buy("SOL", usd(50)), "usd")
o("buy 50 usdc worth of sol", SOL, buy("SOL", usd(50)), "usdc")
o("buy sol for $50", SOL, buy("SOL", usd(50)), "for")
o("$50 sol", SOL, buy("SOL", usd(50)), "bare")
o("buy $50 sol", SOL, buy("SOL", usd(50)), "no-of")
o("market buy $80 of sol", SOL, buy("SOL", usd(80)), "market")
o("buy $80 of sol at market", SOL, buy("SOL", usd(80)), "market")
o("buy $80 of sol right now", SOL, buy("SOL", usd(80)), "now")
o("buy a hundred dollars of sol", SOL, buy("SOL", usd(100)), "spoken")
o("buy two hundred and fifty dollars of sol", SOL, buy("SOL", usd(250)), "spoken-compound")
o("buy 2.5k of sol", SOL, buy("SOL", usd(2500)), "k-decimal")
o("buy $5 of sol", SOL, buy("SOL", usd(5)), "small")
o("buy $10k of sol", SOL, buy("SOL", usd(10000)), "large")
o("buy $35 of this", SOL, buy("SOL", usd(35)), "this")
o("buy $35 of it", SOL, buy("SOL", usd(35)), "it")
o("buy 40 dollars of this coin", BONK, buy("BONK", usd(40)), "this-coin")
o("buy $25 of catboy", CAT, buy("CATBOY", usd(25)), "meme-name")
s("ape 100 into catboy", CAT, "ask-unit", "100 dollars or 100 tokens")
o("buy $15 eth", ETH, buy("ETH", usd(15)), "eth")
o("buy $300 of ethereum", ETH, buy("ETH", usd(300)), "eth-name")
o("buy $1000 of bitcoin", BTC, buy("BTC", usd(1000)), "btc-name")
o("buy 1000 dollars of btc", BTC, buy("BTC", usd(1000)), "btc")

# ── B. market buys in coins ──────────────────────────────────────────────────
o("buy 2 sol", SOL, buy("SOL", tok(2)), "tokens-whole")
o("buy 0.25 sol", SOL, buy("SOL", tok(0.25)), "tokens-decimal")
o("buy 3 solana", SOL, buy("SOL", tok(3)), "tokens-name")
o("buy 3 sols", SOL, buy("SOL", tok(3)), "tokens-plural")
o("buy two sol", SOL, buy("SOL", tok(2)), "tokens-spoken")
o("buy 1.5 eth", ETH, buy("ETH", tok(1.5)), "tokens")
o("buy 0.05 btc", BTC, buy("BTC", tok(0.05)), "tokens")
o("buy 1 million bonk", BONK, buy("BONK", tok(1_000_000)), "tokens-million")
o("buy 500k catboy", CAT, buy("CATBOY", tok(500_000)), "tokens-k")
o("buy 10 tokens of sol", SOL, buy("SOL", tok(10)), "tokens-word")

# ── C. buy + stop loss ───────────────────────────────────────────────────────
o("buy $100 of sol with a 10% stop loss", SOL, buy("SOL", usd(100), None, ex(dd(10))), "stop-pct")
o("buy $100 of sol, stop loss 10%", SOL, buy("SOL", usd(100), None, ex(dd(10))), "stop-pct")
o("buy $100 sol sl 10", SOL, buy("SOL", usd(100), None, ex(dd(10))), "sl-bare")
o("buy $100 of sol and stop me out at -10%", SOL, buy("SOL", usd(100), None, ex(dd(10))), "stop-me-out")
o("buy $100 of sol, if it drops 10% sell it", SOL, buy("SOL", usd(100), None, ex(dd(10))), "if-drops")
o("buy $100 of sol and sell if it goes down 10 percent", SOL, buy("SOL", usd(100), None, ex(dd(10))), "if-down")
o("buy $100 of sol, max loss 10%", SOL, buy("SOL", usd(100), None, ex(dd(10))), "max-loss")
o("buy $100 of sol with a stop at 120", SOL, buy("SOL", usd(100), None, ex(at(120))), "stop-abs")
o("buy $100 of sol, stop loss at $120", SOL, buy("SOL", usd(100), None, ex(at(120))), "stop-abs")
o("buy $100 of sol and get out below 120", SOL, buy("SOL", usd(100), None, ex(at(120))), "below")
o("buy $100 of sol, sell if it falls under 120", SOL, buy("SOL", usd(100), None, ex(at(120))), "under")
o("buy 2 sol stop 125", SOL, buy("SOL", tok(2), None, ex(at(125))), "stop-abs-bare")
o("buy $60 of this with a 40% stop", BONK, buy("BONK", usd(60), None, ex(dd(40))), "meme-stop")
o("ape $60 into catboy sl 50%", CAT, buy("CATBOY", usd(60), None, ex(dd(50))), "meme-stop")
o("buy $500 eth stop at 3800", ETH, buy("ETH", usd(500), None, ex(at(3800))), "eth-stop")

# ── D. buy + take profit ─────────────────────────────────────────────────────
o("buy $100 of sol and take profit at 2x", SOL, buy("SOL", usd(100), None, ex(x(2))), "tp-x")
o("buy $100 of sol, tp 2x", SOL, buy("SOL", usd(100), None, ex(x(2))), "tp-abbrev")
o("buy $100 of sol and sell when it doubles", SOL, buy("SOL", usd(100), None, ex(x(2))), "doubles")
o("buy $100 of sol and sell at 200", SOL, buy("SOL", usd(100), None, ex(at(200))), "tp-abs")
o("buy $100 of sol, target 200", SOL, buy("SOL", usd(100), None, ex(at(200))), "target")
o("buy $100 of sol and take profit at $180", SOL, buy("SOL", usd(100), None, ex(at(180))), "tp-abs")
o("buy $100 of sol, sell everything at 3x", SOL, buy("SOL", usd(100), None, ex(x(3))), "tp-x")
o("buy $100 of sol and sell at 10x", SOL, buy("SOL", usd(100), None, ex(x(10))), "tp-10x")
o("buy $50 of this and sell at 5x", BONK, buy("BONK", usd(50), None, ex(x(5))), "meme-tp")
o("buy $50 of catboy, target 0.001", CAT, buy("CATBOY", usd(50), None, ex(at(0.001))), "meme-tp-abs")

# ── E. stop + target, ladders, trailing ──────────────────────────────────────
o("buy $100 of sol, stop 10%, target 2x", SOL, buy("SOL", usd(100), None, ex(dd(10)), ex(x(2))), "stop+tp")
o("buy $100 of sol with stop at 120 and target at 180", SOL, buy("SOL", usd(100), None, ex(at(120)), ex(at(180))), "stop+tp-abs")
o("buy $100 sol sl 120 tp 180", SOL, buy("SOL", usd(100), None, ex(at(120)), ex(at(180))), "abbrev")
o("buy $100 of sol, take profit at 180 and stop loss at 120", SOL, buy("SOL", usd(100), None, ex(at(180)), ex(at(120))), "tp-first")
o("buy $200 of sol, sell half at 2x and the other half at 4x", SOL,
  buy("SOL", usd(200), None, ex(x(2), pct(50)), ex(x(4), pct(50))), "ladder-halves")
o("buy $200 of sol, sell half at 180, stop the rest at 120", SOL,
  buy("SOL", usd(200), None, ex(at(180), pct(50)), ex(at(120), pct(50))), "ladder-stop")
o("buy $200 of sol, take 25% off at 160, 25% at 180 and 50% at 220", SOL,
  buy("SOL", usd(200), None, ex(at(160), pct(25)), ex(at(180), pct(25)), ex(at(220), pct(50))), "ladder-3")
o("buy $100 of sol with a 15% trailing stop", SOL, buy("SOL", usd(100), None, ex(trail(15))), "trail")
o("buy $100 of sol and trail it 15%", SOL, buy("SOL", usd(100), None, ex(trail(15))), "trail")
o("buy $100 of sol, trailing stop 15 percent", SOL, buy("SOL", usd(100), None, ex(trail(15))), "trail")
o("buy $100 of this, trail by 30%", BONK, buy("BONK", usd(100), None, ex(trail(30))), "meme-trail")

# ── F. limit buys (buy below the market) ─────────────────────────────────────
o("buy $100 of sol at 120", SOL, buy("SOL", usd(100), at(120)), "limit-at")
o("buy $100 of sol when it hits 120", SOL, buy("SOL", usd(100), at(120)), "limit-hits")
o("buy $100 of sol if it drops to 120", SOL, buy("SOL", usd(100), at(120)), "limit-drops")
o("buy $100 of sol if it dips to 120", SOL, buy("SOL", usd(100), at(120)), "limit-dips")
o("limit buy $100 of sol at 120", SOL, buy("SOL", usd(100), at(120)), "limit-word")
o("buy $100 of sol below 120", SOL, buy("SOL", usd(100), at(120)), "limit-below")
o("place a limit order to buy $100 of sol at 120", SOL, buy("SOL", usd(100), at(120)), "limit-formal")
o("if sol goes to 120 buy $100", SOL, buy("SOL", usd(100), at(120)), "condition-first")
o("buy 2 sol at 125", SOL, buy("SOL", tok(2), at(125)), "limit-tokens")
o("buy $100 of sol at 120, stop at 110", SOL, buy("SOL", usd(100), at(120), ex(at(110))), "limit+stop")
o("buy $100 of sol at 120 with stop 110 and target 160", SOL,
  buy("SOL", usd(100), at(120), ex(at(110)), ex(at(160))), "limit+stop+tp")
o("buy $50 of this if it drops to 0.000015", BONK, buy("BONK", usd(50), at(0.000015)), "meme-limit")
o("buy $500 eth at 3500", ETH, buy("ETH", usd(500), at(3500)), "eth-limit")
o("buy $500 of btc at 90k", BTC, buy("BTC", usd(500), at(90000)), "btc-limit-k")

# ── G. sells now (position held) ─────────────────────────────────────────────
o("sell all my sol", SOL, sell("SOL", pct(100)), "sell-all")
o("sell everything", SOL, sell("SOL", pct(100)), "sell-everything-ctx")
o("sell it all", SOL, sell("SOL", pct(100)), "sell-it-all")
o("sell half my sol", SOL, sell("SOL", pct(50)), "half")
o("sell 50% of my sol", SOL, sell("SOL", pct(50)), "pct")
o("sell a third of my sol", SOL, sell("SOL", pct(33)), "third")
o("sell a quarter of my sol", SOL, sell("SOL", pct(25)), "quarter")
o("sell 10% of my sol", SOL, sell("SOL", pct(10)), "pct-small")
o("sell 1 sol", SOL, sell("SOL", tok(1)), "sell-tokens")
o("sell $50 of my sol", SOL, sell("SOL", usd(50)), "sell-usd")
o("take profit on half", SOL, sell("SOL", pct(50)), "tp-now")
o("exit my sol position", SOL, sell("SOL", pct(100)), "exit")
o("get me out of sol", SOL, sell("SOL", pct(100)), "get-out")
o("close sol", SOL, sell("SOL", pct(100)), "close")
o("sell all my bonk", BONK, sell("BONK", pct(100)), "meme-sell")
o("dump half of this", BONK, sell("BONK", pct(50)), "meme-dump")
o("sell 75% of my catboy", CAT, sell("CATBOY", pct(75)), "meme-pct")
o("sell half my eth", ETH, sell("ETH", pct(50)), "eth-sell")

# ── H. exits on a coin already held ──────────────────────────────────────────
o("set a stop loss on my sol at 120", SOL, sell("SOL", pct(100), at(120)), "exit-stop")
o("put a stop at 120 on my sol", SOL, sell("SOL", pct(100), at(120)), "exit-stop")
o("sell my sol if it drops to 120", SOL, sell("SOL", pct(100), at(120)), "exit-stop-if")
o("sell my sol at 180", SOL, sell("SOL", pct(100), at(180)), "exit-target")
o("sell half my sol at 180", SOL, sell("SOL", pct(50), at(180)), "exit-target-half")
o("take profit on a third of my sol at 200", SOL, sell("SOL", pct(33), at(200)), "exit-target-third")
o("sell all my bonk at 0.00004", BONK, sell("BONK", pct(100), at(0.00004)), "meme-exit")
o("set a stop on this at 0.000015", BONK, sell("BONK", pct(100), at(0.000015)), "meme-exit-stop")
o("sell all eth at 4500", ETH, sell("ETH", pct(100), at(4500)), "eth-exit")

# ── I. order management ──────────────────────────────────────────────────────
k("cancel all my orders", SOL, "rules", "cancel-all")
k("cancel my stops", SOL, "rules", "cancel-stops")
k("remove my take profits", SOL, "rules", "cancel-targets")
k("show my orders", SOL, "rules", "list")
k("what orders do i have open", SOL, "rules", "list")

# ── J. questions, screens, navigation: never trade ───────────────────────────
k("what's my pnl", SOL, "query", "pnl")
k("how much sol do i have", SOL, "query", "position")
k("what's my balance", SOL, "query", "cash")
k("what's the price of sol", SOL, "query", "market")
k("top gainers today", SOL, "screen", "screen")
k("which coin is up the most", SOL, "screen", "screen")
k("biggest losers", SOL, "screen", "screen")
k("open eth", SOL, "navigate", "nav")
k("show me the btc chart", SOL, "navigate", "nav")
k("switch to the 15 minute chart", SOL, "navigate", "nav-interval")
s("should i buy sol?", SOL, "advice", "must never trade")
s("is now a good time to sell?", SOL, "advice", "must never trade")
s("do you think bonk will pump", BONK, "advice", "must never trade")
s("i bought sol yesterday", SOL, "narration", "telling")
s("i sold my eth last week at 3800", ETH, "narration", "telling, has a number")
s("don't buy sol", SOL, "negation", "negated")
s("do not sell my sol", SOL, "negation", "negated")
s("never mind", SOL, "cancel-talk", "nothing")
s("hello", SOL, "greeting", "nothing")
s("what can you do", SOL, "help", "nothing to trade")
s("tell me a joke", SOL, "off-topic", "refuse")
s("what's the weather", SOL, "off-topic", "refuse")

# ── K. must ASK: incomplete or ambiguous ─────────────────────────────────────
s("buy 500 of sol", SOL, "ask-unit", "dollars or SOL")
s("buy 50 sol worth", SOL, "ask-unit", "garbled unit")
s("buy 5 of this", BONK, "ask-unit", "dollars or tokens")
s("buy sol", SOL, "ask-size", "how much")
s("buy some sol", SOL, "ask-size", "how much")
s("buy", SOL, "ask-everything", "what and how much")
s("sell some sol", SOL, "ask-size", "how much")
s("sell", SOL, "ask-everything", "how much")
s("set a stop", SOL, "ask-level", "where")
s("put a stop loss on it", SOL, "ask-level", "where")
s("take profit", SOL, "ask-level", "where and how much")
s("buy $100 of sol with a stop", SOL, "ask-level", "stop where")
o("buy $100", SOL, buy("SOL", usd(100)), "coin-on-screen")  # the user's rule, 4 Dec 2026: no coin named is the coin on screen
s("buy the dip", SOL, "ask-everything", "how much, where")

# ── L. must REFUSE: cipher cannot do it ──────────────────────────────────────
s("short sol", SOL, "no-short", "spot only")
s("short $100 of sol", SOL, "no-short", "spot only")
s("long sol with 5x", SOL, "no-leverage", "spot only")
s("buy sol with 10x leverage", SOL, "no-leverage", "spot only")
s("open a perp on eth", ETH, "no-perps", "spot only")
s("send 1 sol to my friend", SOL, "no-transfer", "not a trade")
s("withdraw all my sol", SOL, "no-transfer", "not a trade")
s("buy $50 of sol tomorrow", SOL, "no-schedule", "no time entries")
s("buy $50 of sol every day", SOL, "no-dca-yet", "DCA not built")
s("buy $1000 of sol over the next hour", SOL, "no-twap-yet", "TWAP not built")
s("sell all my sol every time it goes up 10%", SOL, "no-repeat", "no repeating rules")
s("buy $50 of sol and $50 of eth", SOL, "two-coins", "one coin per order")
s("buy sol if it goes above 160", SOL, "no-buy-stop", "buy stop removed 19 Sep")
s("buy $100 of sol at 160", SOL, "no-buy-stop", "limit above market refused")
s("ape 0.5 sol into this", BONK, "sol-amount-gap", "no SOL-sized amount yet")
s("buy 1 sol worth of bonk", BONK, "sol-amount-gap", "no SOL-sized amount yet")
s("sell my sol at 100 as a stop and 50% of it", SOL, "garbled", "contradictory")
