import { env } from './config.mjs';
import { todayEAT } from './validate.mjs';

/**
 * SMS TO PATIENTS: prepared, but OFF until the hospital chooses a paid provider.
 *   SMS_MODE     off (default) | queue (staff approve every message) | auto (sent without approval)
 *   SMS_PROVIDER none (default) | log (dry run, sends nothing) | http (any provider with a simple web API)
 * Patients are only messaged if they ticked the SMS box on the appointment form.
 */
export const EVENTS = ['received', 'confirmed', 'rescheduled', 'cancelled', 'reminder'];
export const smsMode = () => (['queue', 'auto'].includes(env('SMS_MODE')) ? env('SMS_MODE') : 'off');
export const smsProvider = () => (['log', 'http'].includes(env('SMS_PROVIDER')) ? env('SMS_PROVIDER') : 'none');
const MAX_PER_REQUEST = 6;

/* ---- wording. The Amharic text must be checked by a native speaker before it is used. ---- */
const DOCTOR = { 'dr-habtamu': 'Dr. Habtamu Tamrat Derilo', 'dr-matiyas': 'Dr. Matiyas Seid', 'dr-yonatan': 'Dr. Yonatan Gebre' };
const T = {
  en: {
    received: 'Dr. Habtamu Hospital: we received your request {ref}. It is not confirmed yet. We will contact you to confirm a date and time.',
    confirmed: 'Dr. Habtamu Hospital: your appointment is confirmed for {date} at {time}{doctor}. Ref {ref}. To change it call {phone}.',
    rescheduled: 'Dr. Habtamu Hospital: your appointment {ref} is moved to {date} at {time}{doctor}. To change it call {phone}.',
    cancelled: 'Dr. Habtamu Hospital: your appointment {ref} is cancelled. To book again call {phone}.',
    reminder: 'Dr. Habtamu Hospital: reminder of your appointment tomorrow, {date} at {time}{doctor}. Ref {ref}. Call {phone} if you cannot come.',
    withDoctor: ' with {name}',
  },
  am: {
    received: 'ዶ/ር ሃብታሙ ሆስፒታል፡ ጥያቄዎ {ref} ደርሶናል። ገና አልተረጋገጠም። ቀንና ሰዓት ለማረጋገጥ እናገኝዎታለን።',
    confirmed: 'ዶ/ር ሃብታሙ ሆስፒታል፡ ቀጠሮዎ ለ{date} ሰዓት {time}{doctor} ተረጋግጧል። ቁጥር {ref}። ለመቀየር ወደ {phone} ይደውሉ።',
    rescheduled: 'ዶ/ር ሃብታሙ ሆስፒታል፡ ቀጠሮዎ {ref} ወደ {date} ሰዓት {time}{doctor} ተዛውሯል። ለመቀየር ወደ {phone} ይደውሉ።',
    cancelled: 'ዶ/ር ሃብታሙ ሆስፒታል፡ ቀጠሮዎ {ref} ተሰርዟል። እንደገና ለመያዝ ወደ {phone} ይደውሉ።',
    reminder: 'ዶ/ር ሃብታሙ ሆስፒታል፡ የቀጠሮ ማስታወሻ፡ ነገ {date} ሰዓት {time}{doctor} ቀጠሮ አለዎት። ቁጥር {ref}። መምጣት ካልቻሉ ወደ {phone} ይደውሉ።',
    withDoctor: ' ከ{name} ጋር',
  },
};
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export function buildText(rec, event) {
  const lang = rec.patient?.lang === 'am' ? 'am' : 'en'; const t = T[lang];
  const sl = rec.request?.slot;
  const time = sl?.time || ({ morning: lang === 'am' ? 'ጠዋት' : 'the morning', afternoon: lang === 'am' ? 'ከሰዓት' : 'the afternoon' })[rec.request?.preferredTime] || '';
  const doc = DOCTOR[rec.request?.targetDoctor] ? fill(t.withDoctor, { name: DOCTOR[rec.request.targetDoctor] }) : '';
  return fill(t[event], { ref: rec.id, date: rec.request?.appointmentDate || '', time, doctor: doc, phone: env('HOSPITAL_PHONE', '+251 912 243 888') });
}

/* ---- how many messages (and so how much it costs) ---- */
const GSM = new Set(" @£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà".split(''));
const GSM_EXT = new Set('^{}\\[~]|€'.split(''));
export function segmentInfo(text) {
  const chars = [...text]; let units = 0, gsm = true;
  for (const c of chars) { if (GSM.has(c)) units += 1; else if (GSM_EXT.has(c)) units += 2; else { gsm = false; break; } }
  if (gsm) return { encoding: 'GSM-7', length: units, segments: units <= 160 ? 1 : Math.ceil(units / 153) };
  const len = text.length; // UTF-16 units: Amharic and other scripts
  return { encoding: 'Unicode', length: len, segments: len <= 70 ? 1 : Math.ceil(len / 67) };
}

/* ---- sending ---- */
const fillDeep = (node, vars) => typeof node === 'string' ? node.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '')
  : Array.isArray(node) ? node.map(n => fillDeep(n, vars)) : node && typeof node === 'object' ? Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fillDeep(v, vars)])) : node;

async function sendHttp(entry, rec, fetchImpl) {
  const url = env('SMS_HTTP_URL');
  if (!/^https:\/\//.test(url)) return { ok: false, error: 'SMS_HTTP_URL must start with https://' };
  let headers, template;
  try { headers = JSON.parse(env('SMS_HTTP_HEADERS', '{}')); template = JSON.parse(env('SMS_HTTP_BODY', '{}')); } catch { return { ok: false, error: 'SMS_HTTP_HEADERS / SMS_HTTP_BODY must be valid JSON' }; }
  const plain = entry.to.replace(/^\+/, '');
  const body = fillDeep(template, { to: entry.to, to_plain: plain, to_local: '0' + plain.slice(3), message: entry.text, sender: env('SMS_SENDER'), ref: rec.id });
  const form = env('SMS_HTTP_CONTENT_TYPE') === 'form';
  const res = await fetchImpl(url, {
    method: env('SMS_HTTP_METHOD', 'POST'),
    headers: { ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : { 'Content-Type': 'application/json' }), ...headers },
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text().catch(() => '');
  const match = env('SMS_HTTP_SUCCESS_MATCH');
  if (!res.ok) return { ok: false, error: 'Provider answered HTTP ' + res.status };
  if (match && !text.includes(match)) return { ok: false, error: 'Provider reply did not contain the expected success text' };
  return { ok: true };
}

/** Sends one prepared message. Updates the entry; never throws; never prints secrets. */
export async function dispatch(store, rec, entry, actor, { fetchImpl = fetch, now = new Date() } = {}) {
  if (!rec.patient?.smsConsent) return { ok: false, error: 'no_consent' };
  if (smsProvider() === 'none' || smsMode() === 'off') return { ok: false, error: 'no_provider' };
  const dayKey = 'smsday/' + todayEAT(now), day = (await store.get(dayKey)) || { n: 0 };
  if (day.n >= (parseInt(env('SMS_DAILY_LIMIT', '200'), 10) || 200)) return { ok: false, error: 'daily_limit' };
  entry.approvedBy = actor; entry.provider = smsProvider();
  try {
    if (smsProvider() === 'log') { console.log('[sms dry run]', entry.to, entry.text.length, 'chars'); entry.status = 'dryrun'; }
    else {
      const r = await sendHttp(entry, rec, fetchImpl);
      if (!r.ok) { entry.status = 'failed'; entry.error = String(r.error).slice(0, 200); }
      else entry.status = 'sent';
    }
  } catch (e) { entry.status = 'failed'; entry.error = 'Network error: ' + String(e.message || e).slice(0, 100); }
  entry.sentAt = now.toISOString();
  if (entry.status !== 'failed') await store.set(dayKey, { n: day.n + 1 });
  return { ok: entry.status !== 'failed', status: entry.status, error: entry.error };
}

/**
 * Creates the message for an event (a draft for staff to approve, or sent straight away in auto mode).
 * Returns the entry, or null when nothing should be sent. Never throws: SMS problems must not break a booking.
 */
export async function queueSms(store, rec, event, actor = 'system', deps = {}) {
  try {
    if (smsMode() === 'off' || rec.type !== 'appointment' || !rec.patient?.smsConsent || !EVENTS.includes(event)) return null;
    rec.sms ||= [];
    if (rec.sms.length >= MAX_PER_REQUEST) return null;
    const text = buildText(rec, event);
    if (rec.sms.some(s => s.event === event && s.text === text && !['discarded', 'failed'].includes(s.status))) return null;   // never send the same message twice
    const entry = { id: 's' + (rec.sms.length + 1), event, at: (deps.now || new Date()).toISOString(), to: rec.patient.phone, lang: rec.patient.lang || 'en', text, ...segmentInfo(text), status: 'draft', createdBy: actor };
    rec.sms.push(entry);
    if (smsMode() === 'auto') await dispatch(store, rec, entry, 'auto', deps);
    return entry;
  } catch (e) { console.error('queueSms failed', e); return null; }
}
