import { json, sameOrigin, readBody } from '../lib/http.mjs';
import { STATUSES } from '../lib/config.mjs';
import { clean } from '../lib/validate.mjs';
import { getStore } from '../lib/store.mjs';
import { requireUser } from '../lib/session.mjs';
import { audit } from '../lib/audit.mjs';
import { loadSettings } from '../lib/availability.mjs';
import { syncSlotForStatus, reschedule } from '../lib/bookings.mjs';
import { queueSms } from '../lib/sms.mjs';

const strip = ({ visitor, ...rest }) => rest; // the hashed visitor id is internal
const TEXT = { slot_taken: 'That time is already taken.', not_in_schedule: "That time is not in the doctor's schedule.", calendar_off: 'The booking calendar is switched off.', not_an_appointment: 'Only appointments can be rescheduled.', same_slot: 'That is already the booked time.' };

export default async (req, context) => {
  let store;
  try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const a = await requireUser(req, store);
  if (a.response) return a.response;
  const me = a.user.username;
  const id = context?.params?.id;

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const type = url.searchParams.get('type'), status = url.searchParams.get('status');
    const keys = await store.list('req/');
    const all = (await Promise.all(keys.map(k => store.get(k)))).filter(Boolean);
    const counts = { new: all.filter(r => r.status === 'new').length, total: all.length };
    const items = all.filter(r => (!type || r.type === type) && (!status || r.status === status));
    items.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    return json(200, { ok: true, counts, items: items.slice(0, 500).map(strip) });
  }

  // changes and deletes: same-origin + custom header (cookie is also SameSite=Strict)
  if (!sameOrigin(req) || req.headers.get('x-requested-with') !== 'drh-admin') return json(403, { ok: false, error: 'forbidden' });
  if (!id || !/^[AM]-\d{8}-[A-Z2-9]{4}$/.test(id)) return json(400, { ok: false, error: 'bad_id' });
  const rec = await store.get(`req/${id}`);
  if (!rec) return json(404, { ok: false, error: 'not_found' });

  if (req.method === 'PATCH') {
    const parsed = await readBody(req, 4000);
    if (!parsed.body) return json(parsed.status, { ok: false, error: parsed.error });
    const { status, note, slot } = parsed.body;
    const at = new Date().toISOString();
    const settings = (status !== undefined || slot !== undefined) ? await loadSettings(store) : null;
    if (slot !== undefined) {                        // move to another doctor / date / time
      const r = await reschedule(store, rec, slot, settings);
      if (r.error) return json(r.error === 'slot_taken' ? 409 : 400, { ok: false, error: r.error, message: TEXT[r.error] });
      rec.history.push({ at, status: rec.status, by: me, rescheduled: { from: r.from, to: r.to } });
      await audit(store, me, 'request_rescheduled', id, r);
    }
    let statusChanged = false;
    if (status !== undefined) {
      if (!STATUSES.includes(status)) return json(400, { ok: false, error: 'bad_status' });
      const sync = await syncSlotForStatus(store, rec, status, settings);
      if (sync.error) return json(409, { ok: false, error: sync.error, message: TEXT[sync.error] });
      if (status !== rec.status) { rec.status = status; rec.history.push({ at, status, by: me }); statusChanged = true; }
    }
    if (note !== undefined) {
      const text = clean(String(note), 500, { keepNewlines: true });
      if (text) rec.notes.push({ at, by: me, text });
    }
    rec.updatedAt = at;
    // Messages to the patient (drafts for staff approval, or sent at once if SMS_MODE=auto and the patient agreed)
    if (slot !== undefined) await queueSms(store, rec, 'rescheduled', me);
    else if (statusChanged && (status === 'confirmed' || status === 'cancelled')) await queueSms(store, rec, status, me);
    await store.set(`req/${id}`, rec);
    await audit(store, me, 'request_updated', id, { status, note: note ? true : undefined, rescheduled: slot ? true : undefined });
    return json(200, { ok: true, item: strip(rec) });
  }
  if (req.method === 'DELETE') {
    if (a.user.role !== 'admin') return json(403, { ok: false, error: 'forbidden_role' });   // only administrators erase patient data
    await store.delete(`req/${id}`); await audit(store, me, 'request_deleted', id);
    return json(200, { ok: true });
  }
  return json(405, { ok: false, error: 'method_not_allowed' });
};
export const config = { path: ['/api/admin/requests', '/api/admin/requests/:id'] };
