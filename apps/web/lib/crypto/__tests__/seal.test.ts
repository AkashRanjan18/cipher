import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { canSeal, seal, unseal } from "../seal.ts";

test("sealed text opens with the key, and not with another or after an edit", () => {
  process.env.JUP_SESSION_KEY = randomBytes(32).toString("base64");
  assert.ok(canSeal());
  const s = seal("refresh-token-123");
  assert.ok(!s.includes("refresh-token"), "the secret is not readable in the row");
  assert.equal(unseal(s), "refresh-token-123");
  const flipped = s.slice(0, -4) + (s.at(-4) === "A" ? "B" : "A") + s.slice(-3);
  assert.equal(unseal(flipped), null, "an edited row is refused");
  process.env.JUP_SESSION_KEY = randomBytes(32).toString("base64");
  assert.equal(unseal(s), null, "another key cannot open it");
  delete process.env.JUP_SESSION_KEY;
  assert.equal(canSeal(), false);
});
