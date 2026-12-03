/**
 * Encryption for the few secrets cipher keeps for people: today, the Jupiter
 * session that lets the server watch their resting orders.
 *
 * AES-256-GCM, key from JUP_SESSION_KEY (32 bytes, base64), which lives in
 * the host's environment and NEVER in the database. So a copy of the
 * database (a leak, or the nightly backups on Oracle) holds ciphertext
 * that is useless on its own. GCM also refuses anything edited in place.
 *
 * Format: "v1:" + base64(iv 12 | tag 16 | ciphertext). The version lets the
 * key be rotated later without guessing what an old row is.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key(): Buffer | null {
  const raw = process.env.JUP_SESSION_KEY;
  if (!raw) return null;
  const k = Buffer.from(raw, "base64");
  return k.length === 32 ? k : null;
}

/** False when no valid key is set: callers then keep nothing server-side. */
export function canSeal(): boolean {
  return key() !== null;
}

export function seal(plain: string): string {
  const k = key();
  if (!k) throw new Error("JUP_SESSION_KEY is not set to 32 base64 bytes");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}

/** Null for anything that does not decrypt: wrong key, edited, or not ours. */
export function unseal(sealed: string): string | null {
  const k = key();
  if (!k || !sealed.startsWith("v1:")) return null;
  try {
    const raw = Buffer.from(sealed.slice(3), "base64");
    const d = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
