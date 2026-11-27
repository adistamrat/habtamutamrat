import { json, sameOrigin, readBody } from '../lib/http.mjs';
import { getStore } from '../lib/store.mjs';
import { requireUser, guard } from '../lib/session.mjs';
import { clean, todayEAT } from '../lib/validate.mjs';
import { audit } from '../lib/audit.mjs';
import { env } from '../lib/config.mjs';
import { smsMode, smsProvider, EVENTS, buildText, segmentInfo, queueSms, dispatch } from '../lib/sms.mjs';

const MSG = { no_consent: 'This patient did not agree to text messages.', no_provider: 'No SMS provider is connected yet. Use "Copy" and send it by WhatsApp, or connect a provider.', daily_limit: 'The daily SMS limit was reached.' };

// GET /api/admin/sms            -> is SMS on, which provider, how many sent today
// POST /api/admin/requests/:id/sms {action: preview | prepare | send | discard, ...}
export default async (req, context) => {
  let store; try { store = await getStore(); } catch { return json(503, { ok: false, error: 'unavailable' }); }
  const a = await requireUser(req, store); if (a.response) return a.response;
  const id = context?.params?.id;

  if (req.method === 'GET' && !id) {
    const day = (await store.get('smsday/' + todayEAT())) || { n: 0 };
    return json(200, { ok: true, mode: smsMode(), provider: smsProvider(), dailyLimit: parseInt(env('SMS_DAILY_LIMIT', '200'), 10) || 200, sentToday: day.n });
  }
  if (req.method !== 'POST' || !id) return json(405, { ok: false, error: 'method_not_allowed' });
  if (!guard(req, sameOrigin)) return json(403, { ok: false, error: 'forbidden' });
  const parsed = await readBody(req, 4000); if (!parsed.body) return json(parsed.status, { ok: false, error: parsed.error });
  const rec = await store.get(`req/${id}`); if (!rec || rec.type !== 'appointment') return json(404, { ok: false, error: 'not_found' });
  const { action, event, smsId } = parsed.body; const me = a.user.username;

  if (action === 'preview') {            // text only (for copying into WhatsApp); creates nothing
    if (!EVENTS.includes(event)) return json(400, { ok: false, error: 'bad_event' });
    const text = buildText(rec, event); return json(200, { ok: true, text, ...segmentInfo(text), consent: !!rec.patient.smsConsent });
  }
  if (action === 'prepare') {
    if (!EVENTS.includes(event)) return json(400, { ok: false, error: 'bad_event' });
    if (!rec.patient.smsConsent) return json(400, { ok: false, error: 'no_consent', message: MSG.no_consent });
    if (smsMode() === 'off') return json(409, { ok: false, error: 'no_provider', message: MSG.no_provider });
    const e = await queueSms(store, rec, event, me);
    if (!e) return json(409, { ok: false, error: 'duplicate', message: 'That message already exists for this request.' });
    await store.set(`req/${id}`, rec); return json(200, { ok: true, item: rec });
  }
  const entry = (rec.sms || []).find(s => s.id === smsId);
  if (!entry) return json(404, { ok: false, error: 'sms_not_found' });
  if (action === 'discard') {
    if (!['draft', 'failed'].includes(entry.status)) return json(409, { ok: false, error: 'already_final' });
    entry.status = 'discarded'; await store.set(`req/${id}`, rec); await audit(store, me, 'sms_discarded', id, { smsId });
    return json(200, { ok: true, item: rec });
  }
  if (action === 'send') {              // the approval step: a person reads the text and presses Send
    if (!['draft', 'failed'].includes(entry.status)) return json(409, { ok: false, error: 'already_final' });
    if (parsed.body.text !== undefined) { const t = clean(String(parsed.body.text), 480); if (t.length < 5) return json(400, { ok: false, error: 'bad_text' }); entry.text = t; Object.assign(entry, segmentInfo(t)); }
    const r = await dispatch(store, rec, entry, me);
    await store.set(`req/${id}`, rec); await audit(store, me, r.ok ? 'sms_sent' : 'sms_failed', id, { smsId, status: entry.status });
    if (!r.ok && !entry.error && MSG[r.error]) return json(409, { ok: false, error: r.error, message: MSG[r.error], item: rec });
    return json(r.ok ? 200 : 502, { ok: r.ok, error: r.error, item: rec });
  }
  return json(400, { ok: false, error: 'bad_action' });
};
export const config = { path: ['/api/admin/sms', '/api/admin/requests/:id/sms'] };
