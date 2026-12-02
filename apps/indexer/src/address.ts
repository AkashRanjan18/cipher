import { createHash } from "node:crypto";

/**
 * Solana addresses, by hand: base58, and program-derived addresses (PDAs).
 *
 * A PDA is an address a program owns by formula: hash some seeds with the
 * program's id, and keep the first result that is NOT a valid ed25519 public
 * key (so no private key can exist for it). That formula is how cipher finds
 * a graduated token's PumpSwap pool from its mint alone, with no lookup:
 * checked on 2 Dec 2026 against CatBoy's and JOB's real pools, both matched.
 *
 * By hand rather than @solana/web3.js because the indexer has no
 * dependencies, and this is forty lines.
 */
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function decode58(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error(`not base58: ${s}`);
    n = n * 58n + BigInt(i);
  }
  const out: number[] = [];
  while (n > 0n) { out.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const c of s) { if (c !== "1") break; out.unshift(0); }
  return Uint8Array.from(out);
}

export function encode58(b: Uint8Array): string {
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  let s = "";
  while (n > 0n) { s = ALPHABET[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x !== 0) break; s = "1" + s; }
  return s;
}

/* ed25519 field arithmetic, only enough to ask "is this a point on the curve" */
const P = 2n ** 255n - 19n;
const mod = (a: bigint) => ((a % P) + P) % P;
function pow(b: bigint, e: bigint): bigint {
  let r = 1n; b = mod(b);
  while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; }
  return r;
}
const D = mod(-121665n * pow(121666n, P - 2n));
const SQRT_M1 = pow(2n, (P - 1n) / 4n);

export function onCurve(key: Uint8Array): boolean {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(key[i]);
  y &= (1n << 255n) - 1n;
  if (y >= P) return false;
  const y2 = (y * y) % P;
  const u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  const v3 = (v * v * v) % P;
  let x = (u * v3 % P) * pow(u * v3 % P * v3 % P * v % P, (P - 5n) / 8n) % P;
  const vx2 = (v * x % P) * x % P;
  if (vx2 === u) return true;
  if (vx2 === mod(-u)) { x = (x * SQRT_M1) % P; return true; }
  return false;
}

export function findPda(seeds: Uint8Array[], program: string): string {
  const prog = decode58(program);
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256");
    for (const s of seeds) h.update(s);
    h.update(Uint8Array.of(bump));
    h.update(prog);
    h.update("ProgramDerivedAddress");
    const key = new Uint8Array(h.digest());
    if (!onCurve(key)) return encode58(key);
  }
  throw new Error("no PDA");
}
