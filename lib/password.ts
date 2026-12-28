import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";

/**
 * Password + session-token cryptography (pure helpers, unit-testable).
 * Passwords: Node scrypt with a per-user random salt.
 * Session tokens: random 32-byte token in the cookie; only its SHA-256
 * hash is stored in the database, so a DB leak cannot replay sessions.
 */
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number }
) => Promise<Buffer>;

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEYLEN, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, n, r, p, saltB64, hashB64] = stored.split("$");
    if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
    const expected = Buffer.from(hashB64, "base64");
    const actual = await scryptAsync(password, Buffer.from(saltB64, "base64"), expected.length, {
      N: Number(n) || N,
      r: Number(r) || R,
      p: Number(p) || P,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const normalizeUsername = (u: string) => u.trim().toLowerCase();

export function validatePassword(password: string): string | null {
  if (typeof password !== "string" || password.length < 8)
    return "Password must be at least 8 characters.";
  if (password.length > 128) return "Password is too long (maximum 128 characters).";
  return null;
}
