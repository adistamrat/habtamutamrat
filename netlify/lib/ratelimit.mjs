import { createHash } from 'node:crypto';
import { env } from './config.mjs';

/** Visitors are identified by a salted hash of their IP; the raw IP is never stored. */
export const ipHash = (ip) => createHash('sha256').update(env('SESSION_SECRET', 'dev-salt') + '|' + ip).digest('hex').slice(0, 16);

const keyFor = (scope, ip, windowSec, now) => `rl/${scope}/${ipHash(ip)}/${Math.floor(now / 1000 / windowSec)}`;

/** True when the visitor is already at the limit. */
export async function isLimited(store, scope, ip, limit, windowSec, now = Date.now()) {
  const cur = await store.get(keyFor(scope, ip, windowSec, now));
  return !!cur && cur.n >= limit;
}
/** Counts one event for this visitor. */
export async function record(store, scope, ip, windowSec, now = Date.now()) {
  const k = keyFor(scope, ip, windowSec, now);
  const cur = (await store.get(k)) || { n: 0 };
  await store.set(k, { n: cur.n + 1, exp: Math.floor(now / 1000) + windowSec * 2 });
}
/** Used by the daily clean-up job. */
export async function purgeExpired(store, now = Date.now()) {
  let n = 0;
  for (const k of await store.list('rl/')) {
    const v = await store.get(k);
    if (!v || (v.exp && v.exp < now / 1000)) { await store.delete(k); n++; }
  }
  return n;
}
