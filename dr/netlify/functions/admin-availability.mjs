import { json, sameOrigin, readBody } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { requireUser, guard } from '../lib/session.mjs';
import { loadSettings, validateSettings, daySchedule } from '../lib/availability.mjs';
import { audit } from '../lib/audit.mjs';

// GET: any signed-in staff. PUT: administrators. ?date=YYYY-MM-DD adds that day's bookings grid.
export default async (req) => {
  let store; try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const a = await requireUser(req, store, req.method === 'PUT' ? { role: 'admin' } : {});
  if (a.response) return a.response;
  if (req.method === 'GET') {
    const settings = await loadSettings(store); const date = new URL(req.url).searchParams.get('date');
    const out = { ok: true, settings };
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) out.schedule = daySchedule(settings, date, await store.get('day/' + date));
    return json(200, out);
  }
  if (req.method !== 'PUT') return json(405, { ok: false, error: 'method_not_allowed' });
  if (!guard(req, sameOrigin)) return json(403, { ok: false, error: 'forbidden' });
  const parsed = await readBody(req, 30000);
  if (!parsed.body) return json(parsed.status, { ok: false, error: parsed.error });
  const v = validateSettings(parsed.body);
  if (!v.ok) return json(400, { ok: false, error: 'invalid', errors: v.errors });
  v.value.updatedAt = new Date().toISOString(); v.value.updatedBy = a.user.username;
  await store.set('settings/availability', v.value);
  await audit(store, a.user.username, 'availability_updated', '', { enabled: v.value.enabled });
  return json(200, { ok: true, settings: v.value });
};
export const config = { path: '/api/admin/availability' };
