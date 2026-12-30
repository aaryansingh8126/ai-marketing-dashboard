import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sha256 } from "./crypto";

/** Time-based one-time codes (RFC 6238: SHA-1, 30 seconds, 6 digits), which every authenticator app reads. */
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", STEP = 30;
export function base32(b: Buffer) { let bits = 0, v = 0, out = ""; for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += A[(v >>> (bits - 5)) & 31]; bits -= 5; } v &= (1 << bits) - 1; } return bits ? out + A[(v << (5 - bits)) & 31] : out; }
function unbase32(s: string) { let bits = 0, v = 0; const out: number[] = []; for (const c of s.replace(/=+$/, "")) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } v &= (1 << bits) - 1; } return Buffer.from(out); }
export const newSecret = () => base32(randomBytes(20));
export function codeAt(secret: string, step: number) {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = createHmac("sha1", unbase32(secret)).update(m).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const stepNow = (ms = Date.now()) => Math.floor(ms / 1000 / STEP);
/** Returns the matching time step, or null. One step either side allows for a slow clock; a step that was already used is refused. */
export function matchCode(secret: string, code: string, lastStep: number, now = stepNow()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  for (const s of [now, now - 1, now + 1]) if (s > lastStep && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))) return s;
  return null;
}
export const otpUri = (secret: string, email: string) => `otpauth://totp/${encodeURIComponent(`Growth OS:${email}`)}?secret=${secret}&issuer=${encodeURIComponent("Growth OS")}`;
/** 50 random bits each, so a plain hash is enough. */
export const newRecoveryCodes = () => Array.from({ length: 10 }, () => base32(randomBytes(7)).slice(0, 10).replace(/(.{5})/, "$1-"));
export const recoveryHash = (code: string) => sha256("recovery:" + code.toUpperCase().replace(/[^A-Z2-7]/g, ""));
