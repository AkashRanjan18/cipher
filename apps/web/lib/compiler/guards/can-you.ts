import type { Compiled } from "@cipher/shared";
import { plainCharacters } from "../../voice/characters.ts";

/**
 * "CAN YOU BUY $50 OF SOL?" IS A QUESTION, NOT AN INSTRUCTION.
 *
 * The user's rule, 4 Dec 2026: Sana buys or sells only when told to. Asked
 * whether it can, it answers "Yes, I can." and does nothing; the button under
 * the answer is the instruction itself, so one tap places it — the person
 * decides, not Sana. Only orders are held back this way: "can you show my
 * orders" is answered as usual, because showing is not trading.
 */
const ASKED = /^\s*(?:(?:hey|yo|ok|okay|pls|please|sana)[\s,!]+)*(?:can|could)\s+(?:you|u|ya)\s+(?:please\s+|pls\s+|just\s+)?(.+?)[\s?.!]*$/i;

/** The instruction inside "can you …", or null when the sentence is not asked that way. */
export function canYou(text: string): string | null {
  const m = plainCharacters(text).match(ASKED);
  if (!m) return null;
  return m[1].replace(/\s+(?:for\s+me|please|pls)$/i, "").trim() || null;
}

/** Turn an order read from "can you …" into "Yes, I can." with the instruction as its one button. */
export function yesICan(text: string, read: Compiled): Compiled | null {
  const instruction = canYou(text);
  if (!instruction) return null;
  const i = read.intent;
  /* A question about a size ("$6 or 6 SOL?") is still about an order: the
     answer is the same "yes", and the tap re-reads the instruction, which
     asks its own question if it still has one. */
  if (i.kind !== "order" && i.kind !== "clarify") return null;
  return {
    version: read.version,
    intent: {
      kind: "clarify",
      question: "Yes, I can.",
      options: [{ label: "Do it", sentence: instruction }],
    },
    source: read.source,
    warnings: [],
  } as Compiled;
}
