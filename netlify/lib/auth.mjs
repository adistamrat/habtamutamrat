import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { env } from './config.mjs';

export const COOKIE = 'drh_admin';
export const SESSION_SECONDS = 12 * 3600;
const b64u = (s) => Buffer.from(s).toString('base64url');

export function sign(payload, secret) {
  const p = b64u(JSON.stringify(payload));
  return p + '.' + createHmac('sha256', secret).update(p).digest('base64url');
}
export function verify(token, secret) {
  if (!token || !secret) return null;
  const [p, sig] = String(token).split('.');
  if (!p || !sig) return null;
  const want = createHmac('sha256', secret).update(p).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(p, 'base64url').toString());
    return d && d.exp > Date.now() / 1000 ? d : null;
  } catch { return null; }
}
/** Compares digests so the comparison time does not reveal how much of a guess was right. */
export function passwordOk(input, expected) {
  const h = (s) => createHash('sha256').update(String(s)).digest();
  return timingSafeEqual(h(input), h(expected));
}
export function adminConfig() {
  const secret = env('SESSION_SECRET');
  return { secret, ok: secret.length >= 32 };
}
export function readCookie(req, name) {
  const m = (req.headers.get('cookie') || '').split(/;\s*/).map(c => c.split('=')).find(([k]) => k === name);
  return m ? m.slice(1).join('=') : null;
}
export const cookieHeader = (req, token, maxAge) =>
  `${COOKIE}=${token}; HttpOnly; ${new URL(req.url).protocol === 'https:' ? 'Secure; ' : ''}SameSite=Strict; Path=/api/admin; Max-Age=${maxAge}`;
export const newSession = (user) => sign({ sub: user.username, sv: user.sv, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }, adminConfig().secret);
