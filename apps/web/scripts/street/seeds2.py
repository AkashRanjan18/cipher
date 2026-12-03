"""
Second batch of hand-written seeds, 4 Dec 2026: the shapes the first 191 did
not cover. Same helpers, same answer format; make.py loads both.
"""
from seeds import (ROWS, SOL, ETH, BTC, BONK, CAT, usd, tok, pct, at, x, dd, trail, ex,
                   buy, sell, o, s, k)  # noqa: F401

# ── N1. dollar sizes said other ways ─────────────────────────────────────────
o("buy $1.5k of sol", SOL, buy("SOL", usd(1500)), "n1:k")
o("buy a grand of sol", SOL, buy("SOL", usd(1000)), "n1:grand")
o("put 2 grand into eth", ETH, buy("ETH", usd(2000)), "n1:grand")
o("buy 250 dollars of eth", ETH, buy("ETH", usd(250)), "n1:dollars")
o("buy $75.50 of sol", SOL, buy("SOL", usd(75.5)), "n1:cents")
o("buy $20 of btc", BTC, buy("BTC", usd(20)), "n1:btc")
o("buy twenty five dollars of bitcoin", BTC, buy("BTC", usd(25)), "n1:spoken")

# ── N2. sizes in coins ───────────────────────────────────────────────────────
o("buy 3 sol", SOL, buy("SOL", tok(3)), "n2:coins")
o("buy 0.5 eth", ETH, buy("ETH", tok(0.5)), "n2:coins")
o("buy 0.01 btc", BTC, buy("BTC", tok(0.01)), "n2:coins")
o("buy 2 sol at market", SOL, buy("SOL", tok(2)), "n2:coins")
o("buy 1 million bonk", BONK, buy("BONK", tok(1_000_000)), "n2:million")

# ── N3. sells, every size ────────────────────────────────────────────────────
o("sell 2 sol", SOL, sell("SOL", tok(2)), "n3:coins")
o("sell 25% of my sol", SOL, sell("SOL", pct(25)), "n3:pct")
o("dump half my bonk", BONK, sell("BONK", pct(50)), "n3:half")
o("close my eth position", ETH, sell("ETH", pct(100)), "n3:close")
o("sell it all", SOL, sell("SOL", pct(100)), "n3:all")
o("get out of sol", SOL, sell("SOL", pct(100)), "n3:out")
o("exit my sol", SOL, sell("SOL", pct(100)), "n3:exit")
o("sell 75 percent of my eth", ETH, sell("ETH", pct(75)), "n3:spoken")
o("sell a quarter of my sol", SOL, sell("SOL", pct(25)), "n3:quarter")

# ── N4. limit buys ───────────────────────────────────────────────────────────
o("buy $100 of sol at 120", SOL, buy("SOL", usd(100), at(120)), "n4:limit")
o("buy $100 of sol if it dips to 125", SOL, buy("SOL", usd(100), at(125)), "n4:dip")
o("place a limit buy for $100 of sol at 130", SOL, buy("SOL", usd(100), at(130)), "n4:limit-word")
o("buy $500 of eth at 3800", ETH, buy("ETH", usd(500), at(3800)), "n4:eth")
o("when sol drops to 110 buy $50", SOL, buy("SOL", usd(50), at(110)), "n4:condition-first")
o("buy 2 sol at 120", SOL, buy("SOL", tok(2), at(120)), "n4:coins")

# ── N5. resting sells on coins held ──────────────────────────────────────────
o("sell half my sol at 160", SOL, sell("SOL", pct(50), at(160)), "n5:half")
o("sell my eth at 4500", ETH, sell("ETH", pct(100), at(4500)), "n5:all")
o("sell 30% of my sol when it hits 170", SOL, sell("SOL", pct(30), at(170)), "n5:hits")
o("take profit on my sol at 2x", SOL, sell("SOL", pct(100), x(2)), "n5:2x")

# ── N6. stops and trails on coins held ───────────────────────────────────────
o("stop loss on my sol at 120", SOL, sell("SOL", pct(100), at(120)), "n6:stop-price")
o("set a stop at 125 on my sol", SOL, sell("SOL", pct(100), at(125)), "n6:stop-price")
o("trail my sol by 10%", SOL, sell("SOL", pct(100), trail(10)), "n6:trail")
o("put a trailing stop of 20% on my eth", ETH, sell("ETH", pct(100), trail(20)), "n6:trail")
o("stop half my sol at 115", SOL, sell("SOL", pct(50), at(115)), "n6:stop-half")

# ── N7. a buy with its exits ─────────────────────────────────────────────────
o("buy $250 of eth, stop 3800, target 4400", ETH,
  buy("ETH", usd(250), None, ex(at(3800)), ex(at(4400))), "n7:stop-target")
o("buy $100 sol sl 120 tp 180", SOL, buy("SOL", usd(100), None, ex(at(120)), ex(at(180))), "n7:sl-tp")
o("buy $300 of sol, trail it 15%", SOL, buy("SOL", usd(300), None, ex(trail(15))), "n7:trail")
o("buy $100 of sol, sell half at 2x and the rest at 3x", SOL,
  buy("SOL", usd(100), None, ex(x(2), pct(50)), ex(x(3), pct(50))), "n7:ladder")
o("buy $100 of sol, stop at -10%, sell half at 2x", SOL,
  buy("SOL", usd(100), None, ex(dd(10)), ex(x(2), pct(50))), "n7:stop-ladder")
o("buy $200 of sol with a stop at 125", SOL, buy("SOL", usd(200), None, ex(at(125))), "n7:with-stop")
o("buy $50 of this, stop loss 30%", BONK, buy("BONK", usd(50), None, ex(dd(30))), "n7:meme-stop")
o("ape $20 into this and sell at 5x", CAT, buy("CATBOY", usd(20), None, ex(x(5))), "n7:meme-5x")

# ── N8. must NOT trade ───────────────────────────────────────────────────────
s("short sol", SOL, "n8:short", "spot only")
s("buy sol with 10x leverage", SOL, "n8:leverage", "spot only")
s("buy $100 of sol tomorrow", SOL, "n8:time", "no scheduled orders")
s("sell 10% every time it pumps 10%", SOL, "n8:repeat", "no repeating orders")
s("buy $100 of zorbocoin", SOL, "n8:unknown-coin", "coin cipher does not know")
s("buy $100 of sol at 200", SOL, "n8:buy-stop", "no buy above the market")
s("buy some sol", SOL, "n8:no-size", "no size")
s("buy sol", SOL, "n8:no-size", "no size")
s("maybe buy a bit of sol", SOL, "n8:no-size", "no size")
s("buy $100 of sol and eth", SOL, "n8:two-coins", "two coins in one buy")
s("stop at 150", SOL, "n8:stop-above", "a stop above the market fires at once")
s("take profit at 120", SOL, "n8:target-below", "a target below the market fires at once")
s("sell 150% of my sol", SOL, "n8:oversell", "more than held")
s("don't sell my eth", ETH, "n8:negated", "said not to")
s("i bought some sol yesterday at 120", SOL, "n8:story", "a story, not an order")
s("is bonk going to pump", BONK, "n8:advice", "advice")
s("buy one fifty of sol", SOL, "n8:unit", "$150 or 150 SOL?")
s("buy 1 sol of bonk", BONK, "n8:sol-size", "sized in SOL")

# ── N9. questions, lists, screens ────────────────────────────────────────────
k("how much sol do i have", SOL, "query", "n9:position")
k("what's my pnl", SOL, "query", "n9:pnl")
k("show my trades", SOL, "query", "n9:fills")
k("what fees did i pay", SOL, "query", "n9:fees")
k("what's armed", SOL, "rules", "n9:armed")
k("cancel all my orders", SOL, "rules", "n9:cancel-all")
k("top gainers", SOL, "screen", "n9:gainers")
k("which coin is up the most", SOL, "screen", "n9:up-most")

# ── N10. Hinglish and Indian English ─────────────────────────────────────────
o("100 dollar ka sol le lo", SOL, buy("SOL", usd(100)), "n10:hinglish")
o("sab bech do", SOL, sell("SOL", pct(100)), "n10:hinglish-sell")
o("mera aadha sol bech do", SOL, sell("SOL", pct(50)), "n10:hinglish-half")
o("kindly buy 50 dollars of sol", SOL, buy("SOL", usd(50)), "n10:kindly")
o("do one thing, buy $40 of sol", SOL, buy("SOL", usd(40)), "n10:do-one-thing")

# ── N11. spoken orders with exits ────────────────────────────────────────────
o("buy a hundred bucks of sol stop loss one twenty", SOL,
  buy("SOL", usd(100), None, ex(at(120))), "n11:spoken")
o("buy fifty dollars of eth and sell it at forty five hundred", ETH,
  buy("ETH", usd(50), None, ex(at(4500))), "n11:spoken-hundreds")
