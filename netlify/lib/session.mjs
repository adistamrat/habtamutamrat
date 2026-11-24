import { json } from './http.mjs';
import { adminConfig, readCookie, verify, COOKIE } from './auth.mjs';
import { getUser } from './users.mjs';

export const guard = (req, sameOrigin) => sameOrigin(req) && req.headers.get('x-requested-with') === 'drh-admin';

/**
 * Checks the login cookie against the stored account on EVERY request, so disabling an account,
 * resetting its password, or changing ADMIN_PASSWORD signs that person out immediately.
 * Returns { user } or { response } (a ready 401/403/503 answer).
 */
export async function requireUser(req, store, { role, allowMustChange = false } = {}) {
  const cfg = adminConfig();
  if (!cfg.ok) return { response: json(503, { ok: false, error: 'not_configured' }) };
  const t = verify(readCookie(req, COOKIE), cfg.secret);
  const user = t ? await getUser(store, t.sub) : null;
  if (!user || !user.active || user.sv !== t.sv) return { response: json(401, { ok: false, error: 'unauthorized' }) };
  if (user.mustChangePassword && !allowMustChange) return { response: json(403, { ok: false, error: 'password_change_required' }) };
  if (role && user.role !== role) return { response: json(403, { ok: false, error: 'forbidden_role' }) };
  return { user };
}
