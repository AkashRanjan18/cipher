/** Is each model reader answering? Prints names and outcomes, never a key. */
import { providers, askModels } from "../../lib/compiler/llm.ts";
import { secondReader } from "../../lib/compiler/second-reader.ts";
import { SYSTEM, userTurn } from "../../lib/compiler/prompt.ts";
const user = userTurn("buy $50 of sol", { symbol: "SOL", label: "SOL", interval: "1h", hasPosition: false, price: 100 });
for (const p of [...providers(), secondReader()].filter(Boolean) as any[]) {
  const t = Date.now();
  const o = await askModels(SYSTEM, user, { list: [p] });
  console.log(p.name ?? "?", p.model ?? "", o.ok ? `ok ${o.compiled.intent.kind}` : `FAILED ${o.reason}`, `${Date.now() - t}ms`);
}
