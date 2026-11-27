import { json, sameOrigin, readBody } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { listUsers, createUser, updateUser } from '../lib/users.mjs';
import { requireUser, guard } from '../lib/session.mjs';
import { audit } from '../lib/audit.mjs';

const MSG = { bad_username: 'Username: 3-30 letters, digits, dot, dash or underscore.', bad_name: 'Please enter the full name.', bad_role: 'Choose a role.', exists: 'That username is already taken.', not_found: 'No such user.', owner_locked: 'The owner account is managed in the Netlify settings.', cannot_disable_self: 'You cannot disable your own account.', cannot_change_own_role: 'You cannot change your own role.', bad_active: 'Invalid value.' };

// Team management: administrators only.
export default async (req, context) => {
  let store; try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const a = await requireUser(req, store, { role: 'admin' });
  if (a.response) return a.response;

  if (req.method === 'GET') return json(200, { ok: true, users: await listUsers(store) });
  if (!guard(req, sameOrigin)) return json(403, { ok: false, error: 'forbidden' });
  const parsed = await readBody(req, 2000);
  if (!parsed.body) return json(parsed.status, { ok: false, error: parsed.error });

  if (req.method === 'POST') {
    const r = await createUser(store, parsed.body, a.user.username);
    if (r.error) return json(400, { ok: false, error: r.error, message: MSG[r.error] });
    await audit(store, a.user.username, 'user_created', r.user.username, { role: r.user.role });
    return json(200, { ok: true, user: r.user, tempPassword: r.tempPassword });   // shown once, never stored in readable form
  }
  if (req.method === 'PATCH') {
    const name = context?.params?.username;
    const r = await updateUser(store, name, parsed.body, a.user.username);
    if (r.error) return json(r.error === 'not_found' ? 404 : 400, { ok: false, error: r.error, message: MSG[r.error] });
    await audit(store, a.user.username, 'user_updated', name, { ...parsed.body, resetPassword: !!parsed.body.resetPassword });
    return json(200, { ok: true, user: r.user, tempPassword: r.tempPassword });
  }
  return json(405, { ok: false, error: 'method_not_allowed' });
};
export const config = { path: ['/api/admin/users', '/api/admin/users/:username'] };
