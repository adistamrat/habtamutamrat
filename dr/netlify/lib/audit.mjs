import { randomInt } from 'node:crypto';

/** Who did what, and when. Best effort: a failure to log must never block the action itself. */
export async function audit(store, actor, action, target = '', detail = {}) {
  try {
    const at = new Date().toISOString();
    await store.set(`audit/${at}-${randomInt(1000, 9999)}`, { at, actor, action, target, detail });
  } catch (e) { console.error('audit failed', e); }
}
export async function recentAudit(store, limit = 200) {
  const keys = (await store.list('audit/')).sort().reverse().slice(0, limit);
  return (await Promise.all(keys.map(k => store.get(k)))).filter(Boolean);
}
export async function purgeAudit(store, days, now = Date.now()) {
  if (!(days > 0)) return 0;
  const cutoff = new Date(now - days * 86400000).toISOString();
  let n = 0;
  for (const k of await store.list('audit/')) if (k.slice(6, 6 + 24) < cutoff) { await store.delete(k); n++; }
  return n;
}
