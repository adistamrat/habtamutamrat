import { randomInt } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { env } from './config.mjs';

/**
 * One tiny storage interface used everywhere: get / set / delete / list.
 *  - production: Netlify Blobs (private to this site, no extra account needed)
 *  - STORE_BACKEND=memory: tests
 *  - STORE_BACKEND=file:   local development (files in .local-data/)
 * There is deliberately NO silent fallback to memory in production: if the real store
 * cannot be opened the request fails, so a patient is never told "received" when it was not.
 */
const mem = new Map();
export const resetMemoryStore = () => mem.clear();

const memoryStore = () => ({
  async get(k) { const v = mem.get(k); return v === undefined ? null : JSON.parse(v); },
  async set(k, v) { mem.set(k, JSON.stringify(v)); },
  async delete(k) { mem.delete(k); },
  async list(prefix = '') { return [...mem.keys()].filter(k => k.startsWith(prefix)); },
});

const fileStore = () => {
  const dir = path.resolve(env('LOCAL_DATA_DIR', '.local-data'));
  const f = (k) => path.join(dir, encodeURIComponent(k) + '.json');
  return {
    async get(k) { try { return JSON.parse(await fs.readFile(f(k), 'utf8')); } catch { return null; } },
    async set(k, v) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(f(k), JSON.stringify(v)); },
    async delete(k) { try { await fs.unlink(f(k)); } catch { /* already gone */ } },
    async list(prefix = '') { try { return (await fs.readdir(dir)).filter(n => n.endsWith('.json')).map(n => decodeURIComponent(n.slice(0, -5))).filter(k => k.startsWith(prefix)); } catch { return []; } },
  };
};

let netlifyStore;
const blobStore = async () => {
  if (!netlifyStore) {
    const { getStore } = await import('@netlify/blobs');
    const s = getStore({ name: 'drh-requests', consistency: 'strong' });
    netlifyStore = {
      async get(k) { return (await s.get(k, { type: 'json' })) ?? null; },
      async set(k, v) { await s.setJSON(k, v); },
      async delete(k) { await s.delete(k); },
      async list(prefix = '') { const r = await s.list({ prefix }); return (r.blobs || []).map(b => b.key); },
    };
  }
  return netlifyStore;
};

export async function getStore() {
  const b = env('STORE_BACKEND');
  if (b === 'memory') return memoryStore();
  if (b === 'file') return fileStore();
  return blobStore();
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid mix-ups when read aloud
export async function newId(store, prefix, now = new Date()) {
  const d = now.toISOString().slice(0, 10).replace(/-/g, '');
  for (let i = 0; i < 8; i++) {
    const tail = Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    const id = `${prefix}-${d}-${tail}`;
    if (!(await store.get(`req/${id}`))) return id;
  }
  throw new Error('could not allocate id');
}
