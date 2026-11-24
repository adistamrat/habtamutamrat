import { getStore } from '../lib/store.mjs';
import { queueSms, smsMode } from '../lib/sms.mjs';
import { todayEAT } from '../lib/validate.mjs';

// Runs every morning (05:00 UTC = 08:00 in Ethiopia): reminders for CONFIRMED appointments happening tomorrow.
export default async () => {
  if (smsMode() === 'off') return new Response('sms off');
  const store = await getStore();
  const t = new Date(Date.now() + 3 * 3600e3 + 86400e3).toISOString().slice(0, 10);
  let n = 0;
  for (const k of await store.list('req/')) {
    const rec = await store.get(k);
    if (rec?.type === 'appointment' && rec.status === 'confirmed' && rec.request.appointmentDate === t && await queueSms(store, rec, 'reminder')) { await store.set(k, rec); n++; }
  }
  console.log('reminders prepared', n, 'for', t, '(today is', todayEAT() + ')');
  return new Response('ok');
};
export const config = { schedule: '0 5 * * *' };
