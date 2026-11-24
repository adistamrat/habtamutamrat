import { json, clientIp } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { loadSettings, computeAvailability } from '../lib/availability.mjs';
import { DEPARTMENTS, DOCTORS } from '../lib/config.mjs';
import { isLimited, record } from '../lib/ratelimit.mjs';

// Public: lets the appointment form show free times. Reveals no patient information.
export default async (req, context) => {
  if (req.method !== 'GET') return json(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'GET' });
  let store; try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const ip = clientIp(req, context);
  if (await isLimited(store, 'avail', ip, 120, 600)) return json(429, { ok: false, error: 'rate_limited' });
  await record(store, 'avail', ip, 600);
  const s = await loadSettings(store); const q = new URL(req.url).searchParams;
  if (!q.get('date')) return json(200, { ok: true, enabled: s.enabled, maxDaysAhead: s.maxDaysAhead, slotMinutes: s.slotMinutes });
  const department = q.get('department') || '', doctor = q.get('doctor') || 'any';
  if (!DEPARTMENTS.includes(department) || !DOCTORS.includes(doctor)) return json(400, { ok: false, error: 'invalid' });
  const date = q.get('date');
  const day = await store.get('day/' + date);
  const a = computeAvailability(s, { department, doctor, date, day });
  return json(200, { ok: true, enabled: a.enabled, closed: !!a.closed, slots: a.slots.map(({ time, available }) => ({ time, available })) });
};
export const config = { path: '/api/availability' };
