import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE_BACKEND = 'memory';
process.env.ADMIN_PASSWORD = 'correct-horse-battery';
process.env.SESSION_SECRET = 'x'.repeat(48);

const { resetMemoryStore, getStore } = await import('../netlify/lib/store.mjs');
const S = await import('../netlify/lib/sms.mjs');
const A = await import('../netlify/lib/availability.mjs');
const appointments = (await import('../netlify/functions/appointments.mjs')).default;
const session = (await import('../netlify/functions/admin-session.mjs')).default;
const reqs = (await import('../netlify/functions/admin-requests.mjs')).default;
const sms = (await import('../netlify/functions/admin-sms.mjs')).default;
const adminAvail = (await import('../netlify/functions/admin-availability.mjs')).default;
const reminders = (await import('../netlify/functions/sms-reminders.mjs')).default;
const audit = (await import('../netlify/functions/admin-audit.mjs')).default;

const KEYS = ['SMS_MODE', 'SMS_PROVIDER', 'SMS_HTTP_URL', 'SMS_HTTP_HEADERS', 'SMS_HTTP_BODY', 'SMS_HTTP_SUCCESS_MATCH', 'SMS_HTTP_CONTENT_TYPE', 'SMS_SENDER', 'SMS_DAILY_LIMIT'];
const realFetch = globalThis.fetch;
beforeEach(() => { resetMemoryStore(); for (const k of KEYS) delete process.env[k]; });
afterEach(() => { globalThis.fetch = realFetch; });

const H = { 'x-requested-with': 'drh-admin' };
const call = (fn, method, url, { body, cookie, params, ip = '1.1.1.1' } = {}) =>
  fn(new Request('http://localhost' + url, { method, headers: { origin: 'http://localhost', 'content-type': 'application/json', ...H, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), { ip, params });
const owner = async () => (await call(session, 'POST', '/api/admin/session', { body: { username: 'owner', password: 'correct-horse-battery' } })).headers.get('set-cookie').split(';')[0];
const inDays = (n) => new Date(Date.now() + 3 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
let ipn = 0;
const book = async (o = {}) => { const r = await appointments(new Request('http://localhost/x', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ patientName: 'Abebe Kebede', patientPhone: '0911234567', clinicalDepartment: 'trauma', targetDoctor: 'any', appointmentDate: inDays(3), preferredTime: 'morning', patientSymptoms: 'secret diagnosis details', consent: true, smsConsent: true, lang: 'en', ...o }) }), { ip: '9.9.9.' + (++ipn) }); assert.equal(r.status, 200); return (await r.json()).id; };
const get = async (id) => (await getStore()).get('req/' + id);
const patch = (c, id, body) => call(reqs, 'PATCH', '/api/admin/requests/' + id, { cookie: c, params: { id }, body });
const smsAct = (c, id, body) => call(sms, 'POST', `/api/admin/requests/${id}/sms`, { cookie: c, params: { id }, body });

test('message size: GSM-7, extended characters, and Amharic (Unicode) are counted correctly', () => {
  assert.deepEqual(S.segmentInfo('a'.repeat(160)), { encoding: 'GSM-7', length: 160, segments: 1 });
  assert.equal(S.segmentInfo('a'.repeat(161)).segments, 2);
  assert.equal(S.segmentInfo('€'.repeat(80)).segments, 1); assert.equal(S.segmentInfo('€'.repeat(81)).segments, 2);
  assert.equal(S.segmentInfo('ሰላም'.repeat(23)).segments, 1); assert.equal(S.segmentInfo('ሰላም'.repeat(24)).segments, 2);
  assert.equal(S.segmentInfo('ሰላም').encoding, 'Unicode');
});
test('wording: English and Amharic, correct date/time/doctor, and NO medical details', () => {
  const rec = { id: 'A-20261120-ABCD', patient: { lang: 'en' }, request: { appointmentDate: '2026-11-25', preferredTime: 'morning', targetDoctor: 'dr-matiyas', slot: { time: '09:30' }, patientSymptoms: 'secret diagnosis details' } };
  const en = S.buildText(rec, 'confirmed'); assert.ok(en.includes('2026-11-25') && en.includes('09:30') && en.includes('Dr. Matiyas Seid') && en.includes('A-20261120-ABCD') && en.includes('+251 912 243 888'));
  assert.ok(!en.includes('secret'));
  const am = S.buildText({ ...rec, patient: { lang: 'am' } }, 'confirmed'); assert.ok(am.includes('ተረጋግጧል') && am.includes('2026-11-25'));
  for (const e of S.EVENTS) for (const lang of ['en', 'am']) { const t = S.buildText({ ...rec, patient: { lang } }, e); assert.ok(t.length > 20 && !/\{\w+\}/.test(t), e + lang); }
});
test('SMS is OFF by default: nothing is prepared, even with consent', async () => {
  const id = await book(); assert.deepEqual((await get(id)).sms, []);
  assert.equal((await (await call(sms, 'GET', '/api/admin/sms', { cookie: await owner() })).json()).mode, 'off');
});
test('queue mode: consent gates everything; drafts are created for received / confirmed / cancelled', async () => {
  process.env.SMS_MODE = 'queue'; const c = await owner();
  const none = await book({ smsConsent: false }); assert.deepEqual((await get(none)).sms, []);
  assert.equal((await patch(c, none, { status: 'confirmed' })).status, 200); assert.deepEqual((await get(none)).sms, []);
  const id = await book(); let r = await get(id); assert.equal(r.sms.length, 1); assert.equal(r.sms[0].event, 'received'); assert.equal(r.sms[0].status, 'draft'); assert.equal(r.patient.smsConsent, true); assert.ok(r.patient.smsConsentAt);
  await patch(c, id, { status: 'confirmed' }); await patch(c, id, { status: 'confirmed' });
  r = await get(id); assert.deepEqual(r.sms.map(s => s.event), ['received', 'confirmed']);
  await patch(c, id, { status: 'cancelled' }); assert.equal((await get(id)).sms.at(-1).event, 'cancelled');
});
test('Amharic patients get Amharic drafts', async () => {
  process.env.SMS_MODE = 'queue'; const id = await book({ lang: 'am' }); const r = await get(id);
  assert.equal(r.sms[0].lang, 'am'); assert.ok(r.sms[0].text.includes('ደርሶናል')); assert.equal(r.sms[0].encoding, 'Unicode');
});
test('approval step: no provider -> cannot send; dry run works and is audited; staff can edit text first; discard works', async () => {
  process.env.SMS_MODE = 'queue'; const c = await owner(); const id = await book();
  let r = await smsAct(c, id, { action: 'send', smsId: 's1' }); assert.equal(r.status, 409); assert.equal((await r.json()).error, 'no_provider');
  assert.equal((await smsAct(c, id, { action: 'send', smsId: 's1', text: 'hi' })).status, 400);
  process.env.SMS_PROVIDER = 'log';
  r = await smsAct(c, id, { action: 'send', smsId: 's1', text: 'Dr. Habtamu Hospital: edited by staff before sending.' }); assert.equal(r.status, 200);
  const e = (await get(id)).sms[0]; assert.equal(e.status, 'dryrun'); assert.equal(e.text, 'Dr. Habtamu Hospital: edited by staff before sending.'); assert.equal(e.approvedBy, 'owner');
  assert.equal((await smsAct(c, id, { action: 'send', smsId: 's1' })).status, 409);
  assert.equal((await smsAct(c, id, { action: 'discard', smsId: 's1' })).status, 409);
  await patch(c, id, { status: 'confirmed' }); assert.equal((await smsAct(c, id, { action: 'discard', smsId: 's2' })).status, 200); assert.equal((await get(id)).sms[1].status, 'discarded');
  const log = await (await call(audit, 'GET', '/api/admin/audit', { cookie: c })).json(); assert.ok(log.entries.some(x => x.action === 'sms_sent') && log.entries.some(x => x.action === 'sms_discarded'));
});
test('generic web provider: URL, headers and body template are filled safely; failures can be retried', async () => {
  process.env.SMS_MODE = 'queue'; process.env.SMS_PROVIDER = 'http'; process.env.SMS_HTTP_URL = 'https://sms.example.et/api/send';
  process.env.SMS_HTTP_HEADERS = '{"Authorization":"Bearer TOPSECRET"}'; process.env.SMS_SENDER = 'DrHabtamu';
  process.env.SMS_HTTP_BODY = '{"to":"{{to_plain}}","from":"{{sender}}","message":"{{message}}","local":"{{to_local}}","plus":"{{to}}"}';
  const c = await owner(); const id = await book(); const calls = []; let status = 500;
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: status < 400, status, text: async () => 'ok' }; };
  let r = await smsAct(c, id, { action: 'send', smsId: 's1', text: 'Quote " and \\ and\nnewline test message' }); assert.equal(r.status, 502);
  const e = (await get(id)).sms[0]; assert.equal(e.status, 'failed'); assert.ok(!JSON.stringify(e).includes('TOPSECRET'));
  status = 200; r = await smsAct(c, id, { action: 'send', smsId: 's1' }); assert.equal(r.status, 200);
  const sent = calls.at(-1); assert.equal(sent.url, 'https://sms.example.et/api/send'); assert.equal(sent.init.headers.Authorization, 'Bearer TOPSECRET');
  const body = JSON.parse(sent.init.body); assert.deepEqual([body.to, body.from, body.local, body.plus], ['251911234567', 'DrHabtamu', '0911234567', '+251911234567']); assert.ok(body.message.includes('Quote " and'));
  assert.equal((await get(id)).sms[0].status, 'sent');
});
test('provider safety: https only, bad JSON refused, success text can be required', async () => {
  process.env.SMS_MODE = 'queue'; process.env.SMS_PROVIDER = 'http'; process.env.SMS_HTTP_BODY = '{"m":"{{message}}"}';
  const c = await owner(); const id = await book();
  process.env.SMS_HTTP_URL = 'http://insecure.example'; await smsAct(c, id, { action: 'send', smsId: 's1' }); assert.match((await get(id)).sms[0].error, /https/);
  process.env.SMS_HTTP_URL = 'https://x.example'; process.env.SMS_HTTP_HEADERS = '{bad'; await smsAct(c, id, { action: 'send', smsId: 's1' }); assert.match((await get(id)).sms[0].error, /valid JSON/);
  process.env.SMS_HTTP_HEADERS = '{}'; process.env.SMS_HTTP_SUCCESS_MATCH = '"accepted"';
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{"result":"rejected"}' }); await smsAct(c, id, { action: 'send', smsId: 's1' }); assert.equal((await get(id)).sms[0].status, 'failed');
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{"result":"accepted"}' }); await smsAct(c, id, { action: 'send', smsId: 's1' }); assert.equal((await get(id)).sms[0].status, 'sent');
});
test('daily limit stops sending', async () => {
  process.env.SMS_MODE = 'queue'; process.env.SMS_PROVIDER = 'log'; process.env.SMS_DAILY_LIMIT = '1'; const c = await owner();
  const a = await book(), b = await book();
  assert.equal((await smsAct(c, a, { action: 'send', smsId: 's1' })).status, 200);
  const r = await smsAct(c, b, { action: 'send', smsId: 's1' }); assert.equal(r.status, 409); assert.equal((await r.json()).error, 'daily_limit');
  assert.equal((await (await call(sms, 'GET', '/api/admin/sms', { cookie: c })).json()).sentToday, 1);
});
test('auto mode sends straight away (dry run here) only for consenting patients', async () => {
  process.env.SMS_MODE = 'auto'; process.env.SMS_PROVIDER = 'log';
  assert.equal((await get(await book())).sms[0].status, 'dryrun'); assert.deepEqual((await get(await book({ smsConsent: false }))).sms, []);
});
test('preview works for copying into WhatsApp even with SMS off; prepare needs consent and SMS on', async () => {
  const c = await owner(); const id = await book({ smsConsent: false });
  const p = await (await smsAct(c, id, { action: 'preview', event: 'confirmed' })).json(); assert.ok(p.text.includes(id)); assert.equal(p.consent, false);
  assert.equal((await smsAct(c, id, { action: 'prepare', event: 'confirmed' })).status, 400);
  process.env.SMS_MODE = 'queue'; const id2 = await book(); assert.equal((await smsAct(c, id2, { action: 'prepare', event: 'confirmed' })).status, 200);
  assert.equal((await smsAct(c, id2, { action: 'prepare', event: 'confirmed' })).status, 409);
  assert.equal((await smsAct(c, id2, { action: 'preview', event: 'bogus' })).status, 400);
});
test('rescheduling creates a "rescheduled" draft with the new time', async () => {
  process.env.SMS_MODE = 'queue'; const c = await owner();
  const w = Object.fromEntries(A.DAYS.map(d => [d, [['09:00', '11:00']]]));
  await call(adminAvail, 'PUT', '/api/admin/availability', { cookie: c, body: { enabled: true, slotMinutes: 30, maxDaysAhead: 60, minLeadHours: 0, closedDates: [], resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 1, weekly: w } } } });
  const id = await book({ preferredTime: undefined, slotTime: '09:00', appointmentDate: inDays(4) });
  assert.equal((await patch(c, id, { slot: { doctor: 'dr-matiyas', date: inDays(5), time: '10:00' } })).status, 200);
  const last = (await get(id)).sms.at(-1); assert.equal(last.event, 'rescheduled'); assert.ok(last.text.includes(inDays(5)) && last.text.includes('10:00'));
});
test('morning reminders: confirmed appointments tomorrow, once only', async () => {
  process.env.SMS_MODE = 'queue'; const c = await owner();
  const tomorrow = inDays(1), id = await book({ appointmentDate: tomorrow }), other = await book({ appointmentDate: inDays(4) }), unconfirmed = await book({ appointmentDate: tomorrow });
  await patch(c, id, { status: 'confirmed' }); await patch(c, other, { status: 'confirmed' });
  await reminders(); await reminders();
  assert.deepEqual((await get(id)).sms.map(s => s.event), ['received', 'confirmed', 'reminder']);
  assert.ok(!(await get(other)).sms.some(s => s.event === 'reminder')); assert.ok(!(await get(unconfirmed)).sms.some(s => s.event === 'reminder'));
});
test('reminders do nothing while SMS is off', async () => {
  const id = await book({ appointmentDate: inDays(1) }); await patch(await owner(), id, { status: 'confirmed' }); await reminders();
  assert.deepEqual((await get(id)).sms, []);
});
