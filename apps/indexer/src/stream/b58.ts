/**
 * Base58 for the stream's hot path (3 Jan 2027).
 *
 * The stream delivers every address as 32 raw bytes and the reader compares
 * them as text, so about 26 of these run per transaction, ~40,000 a second.
 * dex.ts's version does it in one BigInt and costs ~10 µs a key, half a core
 * at that rate. This is the standard digit-array method on small numbers:
 * same output, measured several times faster. Tested against dex.ts.
 */
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const digits = new Uint8Array(128); // a 64-byte signature is 88 digits

export function b58(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let len = 0;
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < len; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits[len++] = carry % 58;
      carry = (carry / 58) | 0;
    }
  }
  let s = "1".repeat(zeros);
  for (let j = len - 1; j >= 0; j--) s += ALPHABET[digits[j]];
  return s;
}

const INDEX = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) INDEX[ALPHABET.charCodeAt(i)] = i;

/** Text back to bytes. Null for anything that is not base58. */
export function b58decode(s: string): Uint8Array | null {
  const bytes: number[] = [];
  for (let k = 0; k < s.length; k++) {
    const c = s.charCodeAt(k);
    let carry = c < 128 ? INDEX[c] : -1;
    if (carry < 0) return null;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 255;
      carry >>= 8;
    }
    while (carry > 0) bytes.push(carry & 255), (carry >>= 8);
  }
  for (let k = 0; k < s.length && s[k] === "1"; k++) bytes.push(0);
  return Uint8Array.from(bytes.reverse());
}
