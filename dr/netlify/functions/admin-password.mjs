import { json, sameOrigin, readBody } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { cookieHeader, newSession, SESSION_SECONDS } from '../lib/auth.mjs';
import { changeOwnPassword, publicUser } from '../lib/users.mjs';
import { requireUser, guard } from '../lib/session.mjs';
import { audit } from '../lib/audit.mjs';

// Change your own password. All other devices are signed out; this one gets a fresh session.
export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
  if (!guard(req, sameOrigin)) return json(403, { ok: false, error: 'forbidden' });
  let store; try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const a = await requireUser(req, store, { allowMustChange: true });
  if (a.response) return a.response;
  const parsed = await readBody(req, 2000);
  if (!parsed.body) return json(parsed.status, { ok: false, error: parsed.error });
  const r = await changeOwnPassword(store, a.user, String(parsed.body.current || ''), String(parsed.body.next || ''));
  if (r.error) return json(r.error === 'wrong_current' ? 401 : 400, { ok: false, error: r.error, message: r.message });
  await audit(store, a.user.username, 'password_changed');
  return json(200, { ok: true, user: publicUser(r.user) }, { 'Set-Cookie': cookieHeader(req, newSession(r.user), SESSION_SECONDS) });
};
export const config = { path: '/api/admin/password' };
