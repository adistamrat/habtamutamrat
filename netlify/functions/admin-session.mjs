import { json, sameOrigin, readBody, clientIp } from '../lib/http.mjs';
import { LIMITS } from '../lib/config.mjs';
import { getStore } from '../lib/store.mjs';
import { isLimited, record } from '../lib/ratelimit.mjs';
import { adminConfig, cookieHeader, newSession, SESSION_SECONDS } from '../lib/auth.mjs';
import { authenticate, markLogin, publicUser } from '../lib/users.mjs';
import { requireUser, guard } from '../lib/session.mjs';
import { audit } from '../lib/audit.mjs';

export default async (req, context) => {
  let store;
  try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }

  if (req.method === 'GET') {        // "who am I / am I logged in?"
    const a = await requireUser(req, store, { allowMustChange: true });
    return a.response || json(200, { ok: true, user: publicUser(a.user) });
  }
  if (req.method === 'DELETE') {     // log out
    if (!guard(req, sameOrigin)) return json(403, { ok: false, error: 'forbidden' });
    return json(200, { ok: true }, { 'Set-Cookie': cookieHeader(req, '', 0) });
  }
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'GET, POST, DELETE' });
  if (!guard(req, sameOrigin)) return json(403, { ok: false, error: 'forbidden' });
  if (!adminConfig().ok) return json(503, { ok: false, error: 'not_configured' });

  const parsed = await readBody(req, 2000);
  if (!parsed.body) return json(parsed.status, { ok: false, error: parsed.error });
  const username = String(parsed.body.username || '').trim().toLowerCase().slice(0, 40);
  const ip = clientIp(req, context);

  // Two brakes: per visitor and per account, so one account cannot be hammered from many places.
  if (await isLimited(store, 'login', ip, LIMITS.loginFailures, 900) || await isLimited(store, 'login-user', 'u:' + username, LIMITS.loginFailures * 2, 900))
    return json(429, { ok: false, error: 'rate_limited' });

  const user = await authenticate(store, username, parsed.body.password);
  if (!user) {
    await record(store, 'login', ip, 900); await record(store, 'login-user', 'u:' + username, 900);
    await audit(store, username || 'unknown', 'login_failed');
    return json(401, { ok: false, error: 'wrong_login' });   // same answer for unknown user and wrong password
  }
  await markLogin(store, user);
  await audit(store, user.username, 'login');
  return json(200, { ok: true, user: publicUser(user) }, { 'Set-Cookie': cookieHeader(req, newSession(user), SESSION_SECONDS) });
};
export const config = { path: '/api/admin/session' };
