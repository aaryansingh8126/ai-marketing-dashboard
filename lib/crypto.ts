import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { env } from "./env";

const key = () => Buffer.from(env().ENCRYPTION_KEY, "base64");
/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> */
export function encrypt(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}
export function decrypt<T = any>(blob: string): T {
  const [v, iv, tag, ct] = blob.split(".");
  if (v !== "v1") throw new Error("Unknown ciphertext version");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8"));
}
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("base64url");

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>;
const params = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await kdf(p, salt, 32, params)).toString("base64url")}`;
}
export async function verifyPassword(p: string, stored: string) {
  const [s, h] = stored.split(".");
  return timingSafeEqual(await kdf(p, Buffer.from(s, "base64url"), 32, params), Buffer.from(h, "base64url"));
}
