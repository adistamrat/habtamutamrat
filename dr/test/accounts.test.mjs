import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE_BACKEND = 'memory';
process.env.ADMIN_PASSWORD = 'correct-horse-battery';
process.env.SESSION_SECRET = 'x'.repeat(48);

const { resetMemoryStore, getStore } = await import('../netlify/lib/store.mjs');
const { sign } = await import('../netlify/lib/auth.mjs');
const appointments = (await import('../netlify/functions/appointments.mjs')).default;
const session = (await import('../netlify/functions/admin-session.mjs')).default;
const password = (await import('../netlify/functions/admin-password.mjs')).default;
const users = (await import('../netlify/functions/admin-users.mjs')).default;
const audit = (await import('../netlify/functions/admin-audit.mjs')).default;
const reqs = (await import('../netlify/functions/admin-requests.mjs')).default;

beforeEach(() => { resetMemoryStore(); process.env.ADMIN_PASSWORD = 'correct-horse-battery'; process.env.SESSION_SECRET = 'x'.repeat(48); });

const H = { 'x-requested-with': 'drh-admin' };
const call = (fn, method, url, { body, cookie, params, ip = '1.1.1.1', headers = {} } = {}) =>
  fn(new Request('http://localhost' + url, { method, headers: { origin: 'http://localhost', 'content-type': 'application/json', ...H, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), { ip, params });
const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];
const login = async (username, pw, ip) => call(session, 'POST', '/api/admin/session', { body: { username, password: pw }, ip });
const loginCookie = async (u = 'owner', p = 'correct-horse-battery') => { const r = await login(u, p); assert.equal(r.status, 200, `login ${u}`); return cookieOf(r); };
const mkUser = async (ownerCookie, username = 'meron', role = 'staff') => {
  const r = await call(users, 'POST', '/api/admin/users', { cookie: ownerCookie, body: { username, name: 'Meron Alemu', role } });
  assert.equal(r.status, 200); return (await r.json()).tempPassword;
};
const future = () => new Date(Date.now() + 3 * 3600e3 + 5 * 86400e3).toISOString().slice(0, 10);
const submit = () => appointments(new Request('http://localhost/x', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ patientName: 'Abebe Kebede', patientPhone: '0911234567', clinicalDepartment: 'trauma', targetDoctor: 'any', appointmentDate: future(), preferredTime: 'morning', consent: true }) }), { ip: '5.5.5.5' });

test('owner logs in with the ADMIN_PASSWORD setting; the cookie is HttpOnly + Strict', async () => {
  const r = await login('owner', 'correct-horse-battery'); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.user.role, 'admin'); assert.equal(j.user.isOwner, true);
  const c = r.headers.get('set-cookie'); assert.ok(/HttpOnly/.test(c) && /SameSite=Strict/.test(c) && /Path=\/api\/admin/.test(c));
  assert.equal((await call(session, 'GET', '/api/admin/session', { cookie: cookieOf(r) })).status, 200);
});
test('dashboard refuses to work until SESSION_SECRET is set', async () => {
  process.env.SESSION_SECRET = 'short';
  assert.equal((await login('owner', 'correct-horse-battery')).status, 503);
  assert.equal((await call(session, 'GET', '/api/admin/session')).status, 503);
});
test('wrong user and wrong password look identical; per-visitor and per-account lockouts work', async () => {
  const a = await login('nobody', 'whatever-long-pass'), b = await login('owner', 'wrong-password-xx');
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.deepEqual(await a.json(), await b.json());
  for (let i = 0; i < 5; i++) await login('owner', 'bad' + i, '2.2.2.2');
  assert.equal((await login('owner', 'correct-horse-battery', '2.2.2.2')).status, 429);   // one visitor, 5 failures
  for (let i = 0; i < 10; i++) await login('target', 'bad', '10.0.0.' + i);                // many visitors, one account
  assert.equal((await login('target', 'bad', '10.9.9.9')).status, 429);
});
test('login requires the custom CSRF header', async () => {
  const r = await call(session, 'POST', '/api/admin/session', { body: { username: 'owner', password: 'correct-horse-battery' }, headers: { 'x-requested-with': '' } });
  assert.equal(r.status, 403);
});
test('admin creates a staff account; temporary password forces a change before anything else works', async () => {
  const owner = await loginCookie(); const temp = await mkUser(owner);
  assert.match(temp, /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
  const raw = JSON.stringify(await (await getStore()).get('user/meron')); assert.ok(!raw.includes(temp), 'temp password must not be stored readable');
  const first = await login('meron', temp); assert.equal(first.status, 200); assert.equal((await first.json()).user.mustChangePassword, true);
  const c1 = cookieOf(first);
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: c1 })).status, 403);   // password_change_required
  assert.equal((await call(password, 'POST', '/api/admin/password', { cookie: c1, body: { current: temp, next: 'short' } })).status, 400);
  assert.equal((await call(password, 'POST', '/api/admin/password', { cookie: c1, body: { current: temp, next: 'meron-secret-1' } })).status, 400); // contains username
  assert.equal((await call(password, 'POST', '/api/admin/password', { cookie: c1, body: { current: 'wrong', next: 'a-good-new-password' } })).status, 401);
  const ok = await call(password, 'POST', '/api/admin/password', { cookie: c1, body: { current: temp, next: 'a-good-new-password' } });
  assert.equal(ok.status, 200);
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: c1 })).status, 401, 'old session is revoked by the password change');
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: cookieOf(ok) })).status, 200);
  assert.equal((await login('meron', temp)).status, 401); assert.equal((await login('meron', 'a-good-new-password')).status, 200);
});
test('roles: staff work with requests but cannot manage people, read the log, or delete', async () => {
  const owner = await loginCookie(); const temp = await mkUser(owner);
  const c = cookieOf(await call(password, 'POST', '/api/admin/password', { cookie: cookieOf(await login('meron', temp)), body: { current: temp, next: 'a-good-new-password' } }));
  await submit(); const list = await (await call(reqs, 'GET', '/api/admin/requests', { cookie: c })).json(); const id = list.items[0].id;
  assert.equal((await call(users, 'GET', '/api/admin/users', { cookie: c })).status, 403);
  assert.equal((await call(audit, 'GET', '/api/admin/audit', { cookie: c })).status, 403);
  const up = await call(reqs, 'PATCH', '/api/admin/requests/' + id, { cookie: c, params: { id }, body: { status: 'contacted', note: 'Phoned' } });
  const j = await up.json(); assert.equal(j.item.history.at(-1).by, 'meron'); assert.equal(j.item.notes[0].by, 'meron');
  assert.equal((await call(reqs, 'DELETE', '/api/admin/requests/' + id, { cookie: c, params: { id } })).status, 403);
  assert.equal((await call(reqs, 'DELETE', '/api/admin/requests/' + id, { cookie: owner, params: { id } })).status, 200);
});
test('disabling an account signs that person out at once; re-enabling restores access', async () => {
  const owner = await loginCookie(); const temp = await mkUser(owner);
  const c = cookieOf(await call(password, 'POST', '/api/admin/password', { cookie: cookieOf(await login('meron', temp)), body: { current: temp, next: 'a-good-new-password' } }));
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: c })).status, 200);
  assert.equal((await call(users, 'PATCH', '/api/admin/users/meron', { cookie: owner, params: { username: 'meron' }, body: { active: false } })).status, 200);
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: c })).status, 401);
  assert.equal((await login('meron', 'a-good-new-password')).status, 401);
  await call(users, 'PATCH', '/api/admin/users/meron', { cookie: owner, params: { username: 'meron' }, body: { active: true } });
  assert.equal((await login('meron', 'a-good-new-password')).status, 200);
});
test('resetting a password revokes sessions and issues a new temporary password', async () => {
  const owner = await loginCookie(); const temp = await mkUser(owner);
  const c = cookieOf(await call(password, 'POST', '/api/admin/password', { cookie: cookieOf(await login('meron', temp)), body: { current: temp, next: 'a-good-new-password' } }));
  const r = await (await call(users, 'PATCH', '/api/admin/users/meron', { cookie: owner, params: { username: 'meron' }, body: { resetPassword: true } })).json();
  assert.ok(r.tempPassword);
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: c })).status, 401);
  assert.equal((await login('meron', 'a-good-new-password')).status, 401);
  const again = await login('meron', r.tempPassword); assert.equal((await again.json()).user.mustChangePassword, true);
});
test('guard rails: no self-lockout, no editing the owner, no duplicates, bad input refused', async () => {
  const owner = await loginCookie(); const temp = await mkUser(owner, 'admin2', 'admin');
  const a2 = cookieOf(await call(password, 'POST', '/api/admin/password', { cookie: cookieOf(await login('admin2', temp)), body: { current: temp, next: 'a-good-new-password' } }));
  const p = (name, body, cookie = a2) => call(users, 'PATCH', '/api/admin/users/' + name, { cookie, params: { username: name }, body });
  assert.equal((await p('admin2', { active: false })).status, 400);
  assert.equal((await p('admin2', { role: 'staff' })).status, 400);
  assert.equal((await p('owner', { active: false })).status, 400);
  assert.equal((await p('ghost', { active: false })).status, 404);
  const dup = await call(users, 'POST', '/api/admin/users', { cookie: owner, body: { username: 'admin2', name: 'X Y', role: 'staff' } }); assert.equal(dup.status, 400);
  for (const bad of [{ username: 'A', name: 'Ok Name', role: 'staff' }, { username: 'owner', name: 'Ok Name', role: 'staff' }, { username: 'good.name', name: 'Ok Name', role: 'god' }, { username: 'good.name', name: '', role: 'staff' }])
    assert.equal((await call(users, 'POST', '/api/admin/users', { cookie: owner, body: bad })).status, 400, JSON.stringify(bad));
});
test('changing ADMIN_PASSWORD signs the owner out everywhere (password rotation)', async () => {
  const owner = await loginCookie();
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: owner })).status, 200);
  process.env.ADMIN_PASSWORD = 'a-brand-new-owner-password';
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: owner })).status, 401);
  assert.equal((await login('owner', 'correct-horse-battery')).status, 401);
  assert.equal((await login('owner', 'a-brand-new-owner-password')).status, 200);
});
test('forged, tampered and expired cookies are rejected', async () => {
  const owner = await loginCookie();
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: owner.slice(0, -2) + 'xx' })).status, 401);
  const expired = 'drh_admin=' + sign({ sub: 'owner', sv: 'x', exp: Math.floor(Date.now() / 1000) - 5 }, process.env.SESSION_SECRET);
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: expired })).status, 401);
  const forged = 'drh_admin=' + sign({ sub: 'meron', sv: 1, exp: Math.floor(Date.now() / 1000) + 600 }, 'y'.repeat(48));
  assert.equal((await call(reqs, 'GET', '/api/admin/requests', { cookie: forged })).status, 401);
});
test('activity log records who did what (and never passwords)', async () => {
  const owner = await loginCookie(); const temp = await mkUser(owner);
  await login('owner', 'wrong-password-xx');
  const log = await (await call(audit, 'GET', '/api/admin/audit', { cookie: owner })).json();
  const actions = log.entries.map(e => e.action);
  for (const a of ['login', 'user_created', 'login_failed']) assert.ok(actions.includes(a), a);
  assert.ok(!JSON.stringify(log).includes(temp) && !JSON.stringify(log).includes('wrong-password-xx'));
});
