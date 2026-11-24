import { getStore } from '../lib/store.mjs';
import { runPurge } from '../lib/purge.mjs';
import { env } from '../lib/config.mjs';

// Runs once a day. Set RETENTION_DAYS in Netlify to delete requests older than that many days.
export default async () => {
  const days = parseInt(env('RETENTION_DAYS', '0'), 10) || 0;
  const r = await runPurge(await getStore(), days);
  console.log('purge', JSON.stringify(r));
  return new Response('ok');
};
export const config = { schedule: '@daily' };
