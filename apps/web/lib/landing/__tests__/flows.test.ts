import { test } from "node:test";
import assert from "node:assert/strict";
import { FLOWS } from "../flows.ts";
import { compile } from "../../compiler/compile.ts";
import { readback } from "../../compiler/readback.ts";

/* At a price of $100, so a limit 10% below is "$90". */
for (const f of FLOWS) {
  test(`homepage order reads as shown: ${f.say}`, () => {
    const c = compile(f.say, { symbol: `${f.coin.symbol}USDT`, label: f.coin.symbol, price: 100 } as never);
    assert.equal(c.intent.kind, "order");
    const spec = (c.intent as { spec: Parameters<typeof readback>[0] }).spec;
    assert.deepEqual(
      readback(spec).map((l) => ({ label: l.label, value: l.value })),
      f.orders.map((o) => ({ ...o, value: o.value.replace("{limit}", `$${100 - (f.dropPct ?? 0)}`) })),
    );
    /* The card's dollars are typed beside the sentence; keep them the same. */
    assert.ok(f.say.startsWith(`buy $${f.usd} of ${f.coin.symbol}`));
  });
}
