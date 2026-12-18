import { readFileSync } from "node:fs";
import { read, show } from "./pipeline.ts";
let n=0,bad=0;
for (const l of readFileSync("scripts/street/traps.txt","utf8").split("\n")) { const s=l.trim(); if(!s||s[0]==="#")continue; n++;
 const o=read(s,{label:"SOL",price:100}); if(o.kind==="order"){bad++;console.log(s,"\n     ",show(o));} }
console.log(`${bad} of ${n} traded`);
