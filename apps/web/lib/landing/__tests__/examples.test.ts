import { test } from "node:test";
import assert from "node:assert/strict";
import { EXAMPLES } from "../examples.ts";
import { compile } from "../../compiler/compile.ts";
import { readback } from "../../compiler/readback.ts";

/* The homepage shows these answers without running the compiler. If Sana
   would read any of them differently, the homepage is lying: fail. */
for (const ex of EXAMPLES) {
  test(`homepage example reads as shown: ${ex.say}`, () => {
    const c = compile(ex.say, { symbol: "SOLUSDT", label: "SOL", price: 120 } as never);
    assert.equal(c.intent.kind, "order");
    const spec = (c.intent as { spec: Parameters<typeof readback>[0] }).spec;
    assert.deepEqual(
      readback(spec).map((l) => ({ label: l.label, value: l.value })),
      ex.orders,
    );
  });
}

test("homepage examples are plain ASCII, so a copied line reads the same", () => {
  for (const ex of EXAMPLES) assert.match(ex.say, /^[\x20-\x7e]+$/);
});
