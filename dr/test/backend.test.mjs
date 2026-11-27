import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE_BACKEND = 'memory';
process.env.ADMIN_PASSWORD = 'correct-horse-battery';
process.env.SESSION_SECRET = 'x'.repeat(48);

const { resetMemoryStore, getStore } = await import('../netlify/lib/store.mjs');
const { validateAppointment, validateContact, normalizePhone, todayEAT } = await import('../netlify/lib/validate.mjs');
const { handleSubmission } = await import('../netlify/lib/submit.mjs');
const { notify, buildMessage } = await import('../netlify/lib/notify.mjs');
const { sign, verify } = await import('../netlify/lib/auth.mjs');
const { runPurge } = await import('../netlify/lib/purge.mjs');
const appointments = (await import('../netlify/functions/appointments.mjs')).default;
const contact = (await import('../netlify/functions/contact.mjs')).default;

beforeEach(() => { resetMemoryStore(); for (const k of ['TELEGRAM_BOT_TOKEN','TELEGRAM_CHAT_ID','RESEND_API_KEY','NOTIFY_EMAIL_TO','NOTIFY_DETAIL']) delete process.env[k]; process.env.STORE_BACKEND = 'memory'; });

const future = (d = 5) => new Date(Date.now() + 3 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
const goodAppt = (o = {}) => ({ patientName: 'Abebe Kebede', patientPhone: '0911 234 567', patientEmail: '', clinicalDepartment: 'trauma', targetDoctor: 'any', appointmentDate: future(), preferredTime: 'morning', patientSymptoms: 'Knee pain after a fall', consent: true, elapsedMs: 20000, ...o });
const goodMsg = (o = {}) => ({ inquiryType: 'general', fullName: 'Sara Tesfaye', email: 'sara@example.com', phone: '', message: 'Do you accept insurance?', consent: true, elapsedMs: 15000, ...o });
const req = (url, { method = 'POST', body, headers = {}, raw } = {}) => new Request('http://localhost' + url, {
  method, headers: { origin: 'http://localhost', 'content-type': 'application/json', ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
});
const ctx = (ip = '10.0.0.1', params = {}) => ({ ip, params });
const post = (fn, body, o = {}) => fn(req('/x', { body, headers: o.headers }), ctx(o.ip));
const stored = async () => { const s = await getStore(); return Promise.all((await s.list('req/')).map(k => s.get(k))); };

/* ------------------------------------------------------------ validation */
test('phone numbers are normalised to +251 and bad ones rejected', () => {
  for (const ok of ['911234567', '0911234567', '+251 911 234 567', '251-911-234-567', '(0)711234567'.replace('(0)', '0')]) assert.match(normalizePhone(ok), /^\+251[79]\d{8}$/, ok);
  for (const bad of ['', '123', '811234567', '91123456', '9112345678', 'abcdefghi', '0111234567']) assert.equal(normalizePhone(bad), null, bad);
});
test('appointment dates use Addis Ababa time and enforce 0-90 days', () => {
  const now = new Date('2026-11-20T22:30:00Z'); // already Nov 21 in Ethiopia (UTC+3)
  assert.equal(todayEAT(now), '2026-11-21');
  const v = (d) => validateAppointment(goodAppt({ appointmentDate: d }), now);
  assert.equal(v('2026-11-21').ok, true);
  assert.ok(v('2026-11-20').errors.appointmentDate);
  assert.equal(v('2027-02-19').ok, true);
  assert.ok(v('2027-02-20').errors.appointmentDate);
  assert.ok(v('2026-02-30').errors.appointmentDate);
  assert.ok(v('tomorrow').errors.appointmentDate);
});
test('appointment validation catches every bad field and requires consent', () => {
  const r = validateAppointment({ patientName: 'A', patientPhone: '123', patientEmail: 'nope', clinicalDepartment: 'hax', targetDoctor: 'zzz', appointmentDate: '', preferredTime: 'night' });
  assert.equal(r.ok, false);
  for (const f of ['patientName', 'patientPhone', 'patientEmail', 'clinicalDepartment', 'targetDoctor', 'appointmentDate', 'preferredTime', 'consent']) assert.ok(r.errors[f], f);
});
test('control characters and over-long text are cleaned', () => {
  const r = validateAppointment(goodAppt({ patientSymptoms: 'a\u0000b\u202Ec' + 'x'.repeat(900) }));
  assert.equal(r.ok, true);
  assert.ok(r.value.patientSymptoms.length <= 400);
  assert.ok(!/[\u0000\u202E]/.test(r.value.patientSymptoms));
});
test('contact validation: referral needs a physician; email required', () => {
  assert.ok(validateContact(goodMsg({ inquiryType: 'referral' })).errors.referringDoctor);
  assert.equal(validateContact(goodMsg({ inquiryType: 'referral', referringDoctor: 'Dr. X' })).ok, true);
  assert.ok(validateContact(goodMsg({ email: '' })).errors.email);
  assert.ok(validateContact(goodMsg({ message: 'short' })).errors.message);
});

/* ------------------------------------------------------------ appointment endpoint */
test('a valid appointment is SAVED before the API says ok', async () => {
  const res = await post(appointments, goodAppt());
  const j = await res.json();
  assert.equal(res.status, 200); assert.equal(j.ok, true); assert.match(j.id, /^A-\d{8}-[A-Z2-9]{4}$/);
  const [rec] = await stored();
  assert.equal(rec.id, j.id); assert.equal(rec.status, 'new'); assert.equal(rec.patient.phone, '+251911234567');
  assert.equal(rec.request.clinicalDepartment, 'trauma'); assert.ok(rec.consentAt);
  assert.equal(JSON.stringify(rec).includes('10.0.0.1'), false, 'raw IP must never be stored');
});
test('invalid appointment: 400, field errors, nothing stored', async () => {
  const res = await post(appointments, goodAppt({ patientPhone: '12', consent: false }));
  const j = await res.json();
  assert.equal(res.status, 400); assert.equal(j.ok, false); assert.ok(j.errors.patientPhone && j.errors.consent);
  assert.equal((await stored()).length, 0);
});
test('honeypot: bots get a fake ok but nothing is stored', async () => {
  const res = await post(appointments, goodAppt({ 'bot-field': 'http://spam' }));
  assert.equal(res.status, 200); assert.equal((await stored()).length, 0);
});
test('too-fast submissions are refused; missing timer (no JavaScript) is allowed', async () => {
  assert.equal((await post(appointments, goodAppt({ elapsedMs: 400 }))).status, 400);
  const { elapsedMs, ...noTimer } = goodAppt();
  assert.equal((await post(appointments, noTimer)).status, 200);
});
test('rate limit: 5 per hour per visitor, other visitors unaffected', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post(appointments, goodAppt(), { ip: '9.9.9.9' })).status, 200);
  assert.equal((await post(appointments, goodAppt(), { ip: '9.9.9.9' })).status, 429);
  assert.equal((await post(appointments, goodAppt(), { ip: '8.8.8.8' })).status, 200);
});
test('cross-site posts, wrong types, huge bodies and wrong methods are refused', async () => {
  assert.equal((await appointments(req('/x', { body: goodAppt(), headers: { origin: 'https://evil.example' } }), ctx())).status, 403);
  assert.equal((await appointments(req('/x', { raw: 'hi', headers: { 'content-type': 'text/plain' } }), ctx())).status, 415);
  assert.equal((await appointments(req('/x', { raw: JSON.stringify({ patientSymptoms: 'x'.repeat(30000) }) }), ctx())).status, 413);
  assert.equal((await appointments(req('/x', { raw: '{bad json' }), ctx())).status, 400);
  assert.equal((await appointments(req('/x', { method: 'GET' }), ctx())).status, 405);
  assert.equal((await stored()).length, 0);
});
test('plain HTML form post (no JavaScript) is accepted and redirected', async () => {
  const form = new URLSearchParams(Object.entries(goodAppt()).map(([k, v]) => [k, String(v)]));
  form.delete('elapsedMs'); form.set('consent', 'on');
  const res = await appointments(new Request('http://localhost/api/appointments', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' }, body: form.toString() }), ctx());
  assert.equal(res.status, 303); assert.equal(res.headers.get('location'), '/thank-you.html'); assert.equal((await stored()).length, 1);
});
test('if storage is unavailable the patient is told so (never a fake success)', async () => {
  process.env.STORE_BACKEND = 'netlify'; // package not installed here, so opening the store fails
  const res = await post(appointments, goodAppt());
  assert.equal(res.status, 503); assert.equal((await res.json()).ok, false);
  process.env.STORE_BACKEND = 'memory';
});

/* ------------------------------------------------------------ contact endpoint */
test('contact message is saved with its own id prefix', async () => {
  const res = await post(contact, goodMsg()); const j = await res.json();
  assert.equal(res.status, 200); assert.match(j.id, /^M-/);
  const [rec] = await stored(); assert.equal(rec.type, 'message'); assert.equal(rec.sender.email, 'sara@example.com');
});

/* ------------------------------------------------------------ alerts */
const rec = { id: 'A-20261120-ABCD', type: 'appointment', patient: { name: 'Abebe Kebede', phone: '+251911234567' }, request: { clinicalDepartment: 'trauma', appointmentDate: '2026-11-25', preferredTime: 'morning', patientSymptoms: 'Knee' } };
test('alerts are minimal by default (no patient details) and full only when asked', () => {
  const min = buildMessage(rec, false), full = buildMessage(rec, true);
  assert.ok(min.includes('A-20261120-ABCD') && !min.includes('Abebe') && !min.includes('+2519'));
  assert.ok(full.includes('Abebe Kebede') && full.includes('+251911234567'));
});
test('Telegram and email alerts are sent when configured; a failing alert never loses the request', async () => {
  process.env.TELEGRAM_BOT_TOKEN = 't0k'; process.env.TELEGRAM_CHAT_ID = '42'; process.env.RESEND_API_KEY = 'rk'; process.env.NOTIFY_EMAIL_TO = 'a@x.org, b@x.org';
  const calls = []; const fetchImpl = async (url, init) => { calls.push({ url, init }); return { ok: true }; };
  const out = await notify(rec, { fetchImpl });
  assert.deepEqual(out, { telegram: 'sent', email: 'sent' });
  assert.ok(calls.some(c => c.url === 'https://api.telegram.org/bott0k/sendMessage'));
  const mail = calls.find(c => c.url.includes('resend')); assert.deepEqual(JSON.parse(mail.init.body).to, ['a@x.org', 'b@x.org']);
  // through the real flow with a broken network:
  const failing = async () => { throw new Error('network down'); };
  const res = await handleSubmission(req('/x', { body: goodAppt() }), ctx(), { scope: 'appointment', prefix: 'A', type: 'appointment', validate: validateAppointment, thanksPage: '/t', errorPage: '/e', build: (v) => ({ patient: { name: v.patientName, phone: v.patientPhone, email: '' }, request: v }) }, { fetchImpl: failing });
  assert.equal(res.status, 200);
  const [saved] = await stored(); assert.deepEqual(saved.notified, { telegram: 'failed', email: 'failed' });
});

/* ------------------------------------------------------------ retention */
test('retention: old requests are deleted, recent ones kept, 0 days keeps everything', async () => {
  const s = await getStore();
  await s.set('req/A-old', { id: 'A-old', createdAt: new Date(Date.now() - 400 * 86400e3).toISOString() });
  await s.set('req/A-new', { id: 'A-new', createdAt: new Date().toISOString() });
  assert.equal((await runPurge(s, 0)).removed, 0);
  assert.equal((await runPurge(s, 365)).removed, 1);
  assert.deepEqual(await s.list('req/'), ['req/A-new']);
});
