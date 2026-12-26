// Plain JavaScript so scripts/reset-password.mjs can use it without a build step
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

/** @type {(password: string, salt: Buffer, length: number, options: object) => Promise<Buffer>} */
const scryptAsync = promisify(scrypt);
const OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

export const MIN_PASSWORD_LENGTH = 8;

/** @param {string} password */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH, OPTIONS);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

/**
 * @param {string} password
 * @param {string} stored
 */
export async function verifyPassword(password, stored) {
  const [salt, key] = stored.split(":").map((part) => Buffer.from(part, "hex"));
  return timingSafeEqual(
    key,
    await scryptAsync(password, salt, KEY_LENGTH, OPTIONS)
  );
}
