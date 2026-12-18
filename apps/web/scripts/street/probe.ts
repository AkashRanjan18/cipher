/** node --experimental-strip-types scripts/street/probe.ts < sentences.txt — one sentence a line, read by eye. */
import { readFileSync } from "node:fs";
import { read, show } from "./pipeline.ts";
for (const l of readFileSync(0, "utf8").split("\n").filter((x) => x.trim())) console.log(`${l}\n    ${show(read(l, { label: "SOL", price: 100 }))}`);
