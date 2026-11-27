import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE_BACKEND = 'memory';
process.env.ADMIN_PASSWORD = 'correct-horse-battery';
process.env.SESSION_SECRET = 'x'.repeat(48);

const { resetMemoryStore, getStore } = await import('../netlify/lib/store.mjs');
const A = await import('../netlify/lib/availability.mjs');
const appointments = (await import('../netlify/functions/appointments.mjs')).default;
const publicAvail = (await import('../netlify/functions/availability.mjs')).default;
const adminAvail = (await import('../netlify/functions/admin-availability.mjs')).default;
const session = (await import('../netlify/functions/admin-session.mjs')).default;
const users = (await import('../netlify/functions/admin-users.mjs')).default;
const password = (await import('../netlify/functions/admin-password.mjs')).default;
const reqs = (await import('../netlify/functions/admin-requests.mjs')).default;

beforeEach(() => resetMemoryStore());
const H = { 'x-requested-with': 'drh-admin' };
const call = (fn, method, url, { body, cookie, params, ip = '1.1.1.1' } = {}) =>
  fn(new Request('http://localhost' + url, { method, headers: { origin: 'http://localhost', 'content-type': 'application/json', ...H, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), { ip, params });
const owner = async () => (await call(session, 'POST', '/api/admin/session', { body: { username: 'owner', password: 'correct-horse-battery' } })).headers.get('set-cookie').split(';')[0];
const inDays = (n) => new Date(Date.now() + 3 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const allWeek = (ranges) => Object.fromEntries(A.DAYS.map(d => [d, ranges]));
const settingsBody = (o = {}) => ({ enabled: true, slotMinutes: 30, maxDaysAhead: 60, minLeadHours: 0, closedDates: [],
  resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 1, weekly: allWeek([['09:00', '11:00']]) }, 'dr-habtamu': { departments: ['orthopedics'], capacity: 1, weekly: allWeek([['09:00', '10:00']]) }, 'dr-yonatan': { departments: ['rehab'], capacity: 1, weekly: {} } }, ...o });
const enable = async (cookie, o) => { const r = await call(adminAvail, 'PUT', '/api/admin/availability', { cookie, body: settingsBody(o) }); assert.equal(r.status, 200, JSON.stringify(await r.clone().json())); };
const book = (date, slotTime, o = {}, ip = '7.7.7.7') => appointments(new Request('http://localhost/x', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ patientName: 'Abebe Kebede', patientPhone: '0911234567', clinicalDepartment: 'trauma', targetDoctor: 'any', appointmentDate: date, slotTime, consent: true, ...o }) }), { ip });

test('settings validation catches bad times, overlaps, unknown departments, and empty schedules', () => {
  assert.equal(A.validateSettings(settingsBody()).ok, true);
  const bad = (patch, key) => { const r = A.validateSettings(patch); assert.equal(r.ok, false); assert.ok(r.errors[key], key + ' ' + JSON.stringify(r.errors)); };
  bad(settingsBody({ slotMinutes: 25 }), 'slotMinutes');
  bad(settingsBody({ maxDaysAhead: 999 }), 'maxDaysAhead');
  bad(settingsBody({ closedDates: ['2026-02-30'] }), 'closedDates');
  bad(settingsBody({ resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 1, weekly: { mon: [['10:00', '09:00']] } } } }), 'dr-matiyas');
  bad(settingsBody({ resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 1, weekly: { mon: [['09:00', '11:00'], ['10:30', '12:00']] } } } }), 'dr-matiyas');
  bad(settingsBody({ resources: { 'dr-matiyas': { departments: ['dentist'], capacity: 1, weekly: {} } } }), 'dr-matiyas');
  bad(settingsBody({ resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 99, weekly: {} } } }), 'dr-matiyas');
  bad({ ...settingsBody(), resources: {} }, 'enabled');   // cannot switch on with no working hours
  assert.equal(A.validateSettings({ ...settingsBody(), enabled: false, resources: {} }).ok, true);   // can save an empty draft
});
test('slot times follow working hours, lunch gaps and slot length', () => {
  const s = A.validateSettings(settingsBody({ resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 1, weekly: allWeek([['08:00', '10:00'], ['14:00', '15:00']]) } } })).value;
  assert.deepEqual(A.slotTimes(s, 'dr-matiyas', inDays(3)), ['08:00', '08:30', '09:00', '09:30', '14:00', '14:30']);
  assert.deepEqual(A.slotTimes(A.DEFAULT_SETTINGS(), 'dr-matiyas', inDays(3)), []);   // nothing until the clinic supplies hours
});
test('availability: off by default; closed dates, past dates and far dates have no slots', () => {
  const d = A.DEFAULT_SETTINGS(); assert.equal(A.computeAvailability(d, { department: 'trauma', doctor: 'any', date: inDays(2) }).slots.length, 0);
  const s = A.validateSettings(settingsBody({ closedDates: [inDays(2)] })).value;
  assert.equal(A.computeAvailability(s, { department: 'trauma', doctor: 'any', date: inDays(2) }).closed, true);
  assert.equal(A.computeAvailability(s, { department: 'trauma', doctor: 'any', date: inDays(-1) }).closed, true);
  assert.equal(A.computeAvailability(s, { department: 'trauma', doctor: 'any', date: inDays(61) }).closed, true);
  assert.equal(A.computeAvailability(s, { department: 'trauma', doctor: 'any', date: inDays(3) }).slots.length, 4);
});
test("availability: today's slots respect the minimum lead time (Addis Ababa clock)", () => {
  const s = A.validateSettings(settingsBody({ minLeadHours: 2 })).value;
  const now = new Date('2026-11-20T06:15:00Z');   // 09:15 in Ethiopia -> earliest 11:15 -> all 09:00-10:30 slots gone
  assert.equal(A.computeAvailability(s, { department: 'trauma', doctor: 'any', date: '2026-11-20', now }).slots.length, 0);
  assert.equal(A.computeAvailability(s, { department: 'trauma', doctor: 'any', date: '2026-11-21', now }).slots.length, 4);
});
test('availability: department filter, capacity, and "any doctor" merging', () => {
  const s = A.validateSettings(settingsBody({ resources: { 'dr-matiyas': { departments: ['trauma'], capacity: 2, weekly: allWeek([['09:00', '10:00']]) }, 'dr-habtamu': { departments: ['trauma', 'orthopedics'], capacity: 1, weekly: allWeek([['09:00', '10:00']]) }, 'dr-yonatan': { departments: ['rehab'], capacity: 1, weekly: allWeek([['09:00', '10:00']]) } } })).value;
  const date = inDays(3); const day = { slots: { 'dr-matiyas|09:00': ['A-1', 'A-2'] } };
  const t = A.computeAvailability(s, { department: 'trauma', doctor: 'any', date, day });
  assert.deepEqual(t.slots.find(x => x.time === '09:00').resources, ['dr-habtamu']);    // Matiyas full, Habtamu free
  assert.deepEqual(A.computeAvailability(s, { department: 'trauma', doctor: 'dr-matiyas', date, day }).slots.find(x => x.time === '09:00').available, false);
  assert.equal(A.computeAvailability(s, { department: 'rehab', doctor: 'any', date }).slots.length, 2);
  assert.equal(A.computeAvailability(s, { department: 'rehab', doctor: 'dr-matiyas', date }).slots.length, 0);
});
test('slot holds: simultaneous requests for the last place give it to exactly one', async () => {
  const store = await getStore();
  const results = await Promise.all(['A-1', 'A-2', 'A-3', 'A-4', 'A-5'].map(id => A.reserveSlot(store, { resource: 'dr-matiyas', date: inDays(3), time: '09:00', id, capacity: 1 })));
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(((await store.get('day/' + inDays(3))).slots['dr-matiyas|09:00']).length, 1);
});
test('admin saves the schedule; public endpoint shows open times; staff can read but not change it', async () => {
  const c = await owner(); await enable(c);
  const off = await (await call(publicAvail, 'GET', '/api/availability')).json(); assert.equal(off.enabled, true);
  const day = await (await call(publicAvail, 'GET', `/api/availability?department=trauma&doctor=any&date=${inDays(3)}`)).json();
  assert.deepEqual(day.slots.map(s => s.time), ['09:00', '09:30', '10:00', '10:30']);
  assert.ok(!JSON.stringify(day).includes('A-'), 'no booking ids leak');
  assert.equal((await call(publicAvail, 'GET', '/api/availability?department=hax&date=' + inDays(3))).status, 400);
  const tmp = await (await call(users, 'POST', '/api/admin/users', { cookie: c, body: { username: 'meron', name: 'Meron Alemu', role: 'staff' } })).json();
  const login = await call(session, 'POST', '/api/admin/session', { body: { username: 'meron', password: tmp.tempPassword } });
  const sc = (await call(password, 'POST', '/api/admin/password', { cookie: login.headers.get('set-cookie').split(';')[0], body: { current: tmp.tempPassword, next: 'a-good-new-password' } })).headers.get('set-cookie').split(';')[0];
  assert.equal((await call(adminAvail, 'GET', '/api/admin/availability?date=' + inDays(3), { cookie: sc })).status, 200);
  assert.equal((await call(adminAvail, 'PUT', '/api/admin/availability', { cookie: sc, body: settingsBody() })).status, 403);
  assert.equal((await call(adminAvail, 'PUT', '/api/admin/availability', { body: settingsBody() })).status, 401);
});
test('booking: needs a slot; a taken slot gives 409; "any" is assigned to a free doctor; the slot is held in the record', async () => {
  const c = await owner(); await enable(c); const date = inDays(4);
  assert.equal((await book(date, undefined)).status, 400);
  const first = await book(date, '09:00'); assert.equal(first.status, 200);
  const id = (await first.json()).id; const rec = await (await getStore()).get('req/' + id);
  assert.deepEqual(rec.request.slot, { resource: 'dr-matiyas', date, time: '09:00' }); assert.equal(rec.request.preferredTime, 'morning');
  const dup = await book(date, '09:00', {}, '8.8.8.8'); assert.equal(dup.status, 409); assert.equal((await dup.json()).error, 'slot_taken');
  assert.equal((await book(date, '09:30', {}, '9.9.9.9')).status, 200);
  assert.equal((await book(date, '13:00', {}, '6.6.6.6')).status, 409);
  assert.equal((await book(date, '09:00', { clinicalDepartment: 'rehab' }, '5.5.5.5')).status, 409);
  const live = await (await call(publicAvail, 'GET', `/api/availability?department=trauma&doctor=any&date=${date}`)).json();
  assert.deepEqual(live.slots.filter(s => s.available).map(s => s.time), ['10:00', '10:30']);
  assert.equal((await (await getStore()).list('req/')).length, 2, 'refused bookings must not be stored');
});
test('simultaneous patients for one slot: exactly one booking is saved', async () => {
  const c = await owner(); await enable(c); const date = inDays(4);
  const res = await Promise.all([1, 2, 3, 4].map(i => book(date, '10:00', {}, '4.4.4.' + i)));
  assert.equal(res.filter(r => r.status === 200).length, 1); assert.equal(res.filter(r => r.status === 409).length, 3);
  assert.equal((await (await getStore()).list('req/')).length, 1);
});
test('cancelling frees the slot; re-opening it needs the place to still be free', async () => {
  const c = await owner(); await enable(c); const date = inDays(4);
  const id = (await (await book(date, '09:00')).json()).id;
  const patch = (body) => call(reqs, 'PATCH', '/api/admin/requests/' + id, { cookie: c, params: { id }, body });
  assert.equal((await patch({ status: 'cancelled' })).status, 200);
  const other = (await (await book(date, '09:00', {}, '3.3.3.3')).json()).id; assert.ok(other);
  assert.equal((await patch({ status: 'confirmed' })).status, 409);
  assert.equal((await (await getStore()).get('req/' + id)).status, 'cancelled');
});
test('staff reschedule: validated against the schedule, frees the old place, records history', async () => {
  const c = await owner(); await enable(c); const d1 = inDays(4), d2 = inDays(5);
  const id = (await (await book(d1, '09:00')).json()).id; await book(d1, '09:30', {}, '2.2.2.2');
  const mv = (body) => call(reqs, 'PATCH', '/api/admin/requests/' + id, { cookie: c, params: { id }, body: { slot: body } });
  assert.equal((await mv({ doctor: 'dr-matiyas', date: d1, time: '09:30' })).status, 409);
  assert.equal((await mv({ doctor: 'dr-matiyas', date: d1, time: '23:00' })).status, 400);
  assert.equal((await mv({ doctor: 'dr-matiyas', date: d1, time: '09:00' })).status, 400);
  assert.equal((await mv({ doctor: 'nobody', date: d1, time: '09:00' })).status, 400);
  const ok = await mv({ doctor: 'dr-matiyas', date: d2, time: '10:00' }); assert.equal(ok.status, 200);
  const item = (await ok.json()).item; assert.deepEqual(item.request.slot, { resource: 'dr-matiyas', date: d2, time: '10:00' }); assert.equal(item.request.appointmentDate, d2);
  assert.ok(item.history.at(-1).rescheduled.from.includes(d1));
  const day1 = await (await getStore()).get('day/' + d1); assert.ok(!(day1.slots['dr-matiyas|09:00'] || []).includes(id));
  assert.equal((await book(d1, '09:00', {}, '1.2.3.4')).status, 200, 'old place is free again');
});
test('while the calendar is off, requests still work the old way (morning / afternoon)', async () => {
  const res = await appointments(new Request('http://localhost/x', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ patientName: 'Abebe Kebede', patientPhone: '0911234567', clinicalDepartment: 'trauma', targetDoctor: 'any', appointmentDate: inDays(3), preferredTime: 'morning', consent: true }) }), { ip: '1.1.1.1' });
  assert.equal(res.status, 200); assert.equal((await (await getStore()).get('req/' + (await res.json()).id)).request.slot, undefined);
});
test('old day records are cleaned up', async () => {
  const s = await getStore(); await s.set('day/2020-01-01', { slots: {} }); await s.set('day/' + inDays(2), { slots: {} });
  assert.equal(await A.purgeDays(s), 1); assert.deepEqual(await s.list('day/'), ['day/' + inDays(2)]);
});
