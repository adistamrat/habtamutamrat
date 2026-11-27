import { json } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { requireUser } from '../lib/session.mjs';
import { recentAudit } from '../lib/audit.mjs';

export default async (req) => {
  let store; try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const a = await requireUser(req, store, { role: 'admin' });
  if (a.response) return a.response;
  return json(200, { ok: true, entries: await recentAudit(store, 200) });
};
export const config = { path: '/api/admin/audit' };
