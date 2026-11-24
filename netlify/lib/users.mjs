import { createHash } from 'node:crypto';
import { env } from './config.mjs';
import { hashPassword, verifyPassword, burnTime, generateTempPassword, passwordProblem } from './passwords.mjs';
import { passwordOk } from './auth.mjs';

export const OWNER = 'owner';
export const ROLES = ['admin', 'staff'];
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/** The built-in "owner" account is controlled by the ADMIN_PASSWORD setting in Netlify (the recovery login). */
const ownerEnabled = () => env('ADMIN_PASSWORD').length >= 10;
// Session version of the owner changes whenever ADMIN_PASSWORD changes, which signs the owner out everywhere.
const ownerSv = () => createHash('sha256').update('owner|' + env('ADMIN_PASSWORD')).digest('hex').slice(0, 12);
const ownerUser = () => ({ username: OWNER, name: 'Owner', role: 'admin', active: true, sv: ownerSv(), isOwner: true, mustChangePassword: false });

export const publicUser = (u) => u && ({ username: u.username, name: u.name, role: u.role, active: u.active, mustChangePassword: !!u.mustChangePassword, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null, isOwner: !!u.isOwner });

export async function getUser(store, username) {
  if (username === OWNER) return ownerEnabled() ? ownerUser() : null;
  if (!USERNAME_RE.test(String(username))) return null;
  return store.get('user/' + username);
}
export async function listUsers(store) {
  const keys = await store.list('user/');
  const users = (await Promise.all(keys.map(k => store.get(k)))).filter(Boolean).sort((a, b) => a.username.localeCompare(b.username));
  return [...(ownerEnabled() ? [ownerUser()] : []), ...users].map(publicUser);
}

/** Returns the user when the password is right and the account is active, else null. */
export async function authenticate(store, username, password) {
  const name = String(username || '').trim().toLowerCase();
  if (typeof password !== 'string' || password.length > 200) return null;
  if (name === OWNER) return ownerEnabled() && passwordOk(password, env('ADMIN_PASSWORD')) ? ownerUser() : null;
  const u = USERNAME_RE.test(name) ? await store.get('user/' + name) : null;
  if (!u) { await burnTime(password); return null; }
  const ok = await verifyPassword(password, u.passwordHash);
  return ok && u.active ? u : null;
}
export async function markLogin(store, u) {
  if (u.isOwner) return;
  u.lastLoginAt = new Date().toISOString();
  await store.set('user/' + u.username, u);
}

export async function createUser(store, { username, name, role }, actor) {
  const un = String(username || '').trim().toLowerCase();
  const nm = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!USERNAME_RE.test(un) || un === OWNER) return { error: 'bad_username' };
  if (nm.length < 2) return { error: 'bad_name' };
  if (!ROLES.includes(role)) return { error: 'bad_role' };
  if (await store.get('user/' + un)) return { error: 'exists' };
  const tempPassword = generateTempPassword();
  const user = { username: un, name: nm, role, active: true, sv: 1, mustChangePassword: true, passwordHash: await hashPassword(tempPassword), createdAt: new Date().toISOString(), createdBy: actor, lastLoginAt: null };
  await store.set('user/' + un, user);
  return { user: publicUser(user), tempPassword };
}

/** patch: { active?, role?, name?, resetPassword? }. Anything that changes access bumps the session version. */
export async function updateUser(store, username, patch, actor) {
  if (username === OWNER) return { error: 'owner_locked' };
  const u = await getUser(store, username);
  if (!u) return { error: 'not_found' };
  let revoke = false, tempPassword;
  if (patch.active !== undefined) {
    if (typeof patch.active !== 'boolean') return { error: 'bad_active' };
    if (username === actor && !patch.active) return { error: 'cannot_disable_self' };
    if (u.active !== patch.active) { u.active = patch.active; revoke = true; }
  }
  if (patch.role !== undefined) {
    if (!ROLES.includes(patch.role)) return { error: 'bad_role' };
    if (username === actor && patch.role !== u.role) return { error: 'cannot_change_own_role' };
    if (u.role !== patch.role) { u.role = patch.role; revoke = true; }
  }
  if (patch.name !== undefined) {
    const nm = String(patch.name).trim().replace(/\s+/g, ' ').slice(0, 60);
    if (nm.length < 2) return { error: 'bad_name' };
    u.name = nm;
  }
  if (patch.resetPassword) {
    tempPassword = generateTempPassword();
    u.passwordHash = await hashPassword(tempPassword); u.mustChangePassword = true; revoke = true;
  }
  if (revoke) u.sv = (u.sv || 1) + 1;
  await store.set('user/' + username, u);
  return { user: publicUser(u), tempPassword };
}

export async function changeOwnPassword(store, user, current, next) {
  if (user.isOwner) return { error: 'owner_uses_env' };
  const u = await store.get('user/' + user.username);
  if (!u || !(await verifyPassword(current, u.passwordHash))) return { error: 'wrong_current' };
  const problem = passwordProblem(next, u.username);
  if (problem) return { error: 'weak_password', message: problem };
  if (await verifyPassword(next, u.passwordHash)) return { error: 'same_password', message: 'Choose a different password from the current one.' };
  u.passwordHash = await hashPassword(next); u.mustChangePassword = false; u.sv = (u.sv || 1) + 1; u.passwordChangedAt = new Date().toISOString();
  await store.set('user/' + u.username, u);
  return { user: u };
}
