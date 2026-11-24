import { purgeExpired } from './ratelimit.mjs';
import { purgeDays } from './availability.mjs';
import { purgeAudit } from './audit.mjs';

/** Deletes requests older than `days`. days <= 0 means "keep everything". */
export async function runPurge(store, days, now = Date.now(), auditDays = 400) {
  let removed = 0;
  if (days > 0) {
    const cutoff = now - days * 86400000;
    for (const k of await store.list('req/')) {
      const r = await store.get(k);
      if (r && Date.parse(r.createdAt) < cutoff) { await store.delete(k); removed++; }
    }
  }
  const limiter = await purgeExpired(store, now);
  const daysRemoved = await purgeDays(store, new Date(now));
  const audits = await purgeAudit(store, auditDays, now);
  return { removed, limiter, daysRemoved, audits };
}
