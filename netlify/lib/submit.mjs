import { LIMITS } from './config.mjs';
import { json, redirect, sameOrigin, wantsHtml, readBody, clientIp } from './http.mjs';
import { getStore, newId } from './store.mjs';
import { isLimited, record as countHit, ipHash } from './ratelimit.mjs';
import { spamCheck } from './validate.mjs';
import { notify } from './notify.mjs';
import { queueSms } from './sms.mjs';

/**
 * Shared flow for the appointment and contact forms:
 * origin check -> size/type check -> rate limit -> spam check -> validation -> SAVE -> alert -> answer.
 * The answer says "ok" only after the request has really been saved.
 */
export async function handleSubmission(req, context, spec, deps = {}) {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
  const html = wantsHtml(req);
  const fail = (status, error, extra = {}) =>
    html ? redirect(`${spec.errorPage}?error=${error}`) : json(status, { ok: false, error, ...extra });

  if (!sameOrigin(req)) return fail(403, 'forbidden');
  const parsed = await readBody(req, LIMITS.bodyBytes);
  if (!parsed.body) return fail(parsed.status, parsed.error);
  const body = parsed.body;

  let store;
  try { store = await getStore(); } catch (e) { console.error('storage unavailable', e); return fail(503, 'unavailable'); }

  const ip = clientIp(req, context);
  try { if (await isLimited(store, spec.scope, ip, LIMITS.submissionsPerHour, 3600)) return fail(429, 'rate_limited'); }
  catch (e) { console.error('rate limit check failed', e); return fail(503, 'unavailable'); }

  const spam = spamCheck(body);
  if (spam === 'honeypot') return html ? redirect(spec.thanksPage) : json(200, { ok: true, id: 'received' }); // bots get no signal
  if (spam === 'too_fast') return fail(400, 'too_fast');

  const now = deps.now || new Date();
  let ctx = null;
  try { ctx = spec.loadContext ? await spec.loadContext(store) : null; } catch (e) { console.error('context failed', e); return fail(503, 'unavailable'); }
  const v = spec.validate(body, now, ctx);
  if (!v.ok) return fail(400, 'invalid', { errors: v.errors });

  let rec, held = null;
  try {
    const id = await newId(store, spec.prefix, now);
    // Optional step: hold a calendar slot BEFORE saving, so two patients cannot get the same place.
    let extra = {};
    if (spec.reserve) {
      const r = await spec.reserve(v.value, { store, now, id, ctx });
      if (r.error) return fail(r.status || 409, r.error);
      extra = r.extra || {}; held = r.held || null;
    }
    rec = {
      id, type: spec.type, createdAt: now.toISOString(), updatedAt: now.toISOString(), status: 'new',
      consentAt: now.toISOString(), visitor: ipHash(ip),
      history: [{ at: now.toISOString(), status: 'new', by: 'patient' }], notes: [], notified: {}, sms: [],
      ...spec.build(v.value, extra),
    };
    await store.set(`req/${id}`, rec);          // <-- the request is safe from here on
    await countHit(store, spec.scope, ip, 3600);
  } catch (e) {
    console.error('could not save request', e);
    if (held && spec.release) { try { await spec.release(held, { store }); } catch { /* best effort */ } }
    return fail(503, 'unavailable');
  }

  // Optional staff alerts. A failure here is recorded but never turns a saved request into an error.
  try {
    rec.notified = await notify(rec, { fetchImpl: deps.fetchImpl });
    await queueSms(store, rec, 'received', 'system', { fetchImpl: deps.fetchImpl, now });
    await store.set(`req/${rec.id}`, rec);
  } catch (e) { console.error('alert step failed', e); }

  return html ? redirect(spec.thanksPage) : json(200, { ok: true, id: rec.id });
}
