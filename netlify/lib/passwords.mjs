import { scrypt, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// scrypt is built into Node: slow on purpose, so stolen hashes are hard to crack.
const N = 16384, R = 8, P = 1, KEYLEN = 32;
const run = (pw, salt, n, r, p, len) => new Promise((res, rej) =>
  scrypt(String(pw), salt, len, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await run(pw, salt, N, R, P, KEYLEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(pw, stored) {
  try {
    const [alg, n, r, p, s, h] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const want = Buffer.from(h, 'base64url');
    const got = await run(pw, Buffer.from(s, 'base64url'), +n, +r, +p, want.length);
    return want.length === got.length && timingSafeEqual(want, got);
  } catch { return false; }
}
let dummy;
/** Used for unknown usernames so a wrong username takes as long as a wrong password. */
export async function burnTime(pw) { dummy ??= await hashPassword('not-a-real-password'); await verifyPassword(pw, dummy); }

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateTempPassword() {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${part()}-${part()}-${part()}`;
}
/** Returns an error message, or '' when the password is acceptable. */
export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 100) return 'Use at most 100 characters.';
  if (/^(.)\1+$/.test(pw)) return 'Choose a less repetitive password.';
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return 'The password must not contain your username.';
  return '';
}
