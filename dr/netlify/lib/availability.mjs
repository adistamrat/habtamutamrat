import { DEPARTMENTS, DOCTORS, TZ_OFFSET_MIN } from './config.mjs';
import { todayEAT } from './validate.mjs';

/**
 * BOOKING CALENDAR
 * Off by default. While `enabled` is false the website keeps using the simple
 * "morning / afternoon" request. When the clinic's real schedule is entered in the
 * dashboard (Availability tab) and switched on, patients pick a real time slot.
 */
export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const RESOURCES = DOCTORS.filter(d => d !== 'any');
export const SLOT_MINUTES = [10, 15, 20, 30, 45, 60, 90];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const toHHMM = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

export const DEFAULT_SETTINGS = () => ({
  enabled: false, slotMinutes: 30, maxDaysAhead: 60, minLeadHours: 2,
  // Which department each doctor serves follows the website; weekly hours are EMPTY until the clinic supplies them.
  resources: {
    'dr-habtamu': { departments: ['orthopedics'], capacity: 1, weekly: {} },
    'dr-matiyas': { departments: ['trauma'], capacity: 1, weekly: {} },
    'dr-yonatan': { departments: ['rehab'], capacity: 1, weekly: {} },
  },
  closedDates: [], updatedAt: null, updatedBy: null,
});

export async function loadSettings(store) {
  const saved = await store.get('settings/availability');
  const d = DEFAULT_SETTINGS();
  return saved ? { ...d, ...saved, resources: { ...d.resources, ...(saved.resources || {}) } } : d;
}

const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/** Strict check of what an administrator submits. Returns { ok, errors, value }. */
export function validateSettings(input) {
  const errors = {};
  const v = DEFAULT_SETTINGS();
  if (typeof input !== 'object' || !input) return { ok: false, errors: { _: 'Invalid data.' } };
  v.enabled = input.enabled === true;
  if (!SLOT_MINUTES.includes(Number(input.slotMinutes))) errors.slotMinutes = 'Choose one of: ' + SLOT_MINUTES.join(', ') + ' minutes.'; else v.slotMinutes = Number(input.slotMinutes);
  const md = Number(input.maxDaysAhead); if (!(md >= 1 && md <= 180)) errors.maxDaysAhead = 'Between 1 and 180 days.'; else v.maxDaysAhead = Math.floor(md);
  const ml = Number(input.minLeadHours); if (!(ml >= 0 && ml <= 72)) errors.minLeadHours = 'Between 0 and 72 hours.'; else v.minLeadHours = ml;
  for (const id of RESOURCES) {
    const r = (input.resources || {})[id] || {}; const out = { departments: [], capacity: 1, weekly: {} };
    const deps = Array.isArray(r.departments) ? r.departments : [];
    if (!deps.every(d => DEPARTMENTS.includes(d))) errors[id] = 'Unknown department.'; else out.departments = [...new Set(deps)];
    const cap = Number(r.capacity ?? 1); if (!(cap >= 1 && cap <= 10)) errors[id] = 'Capacity must be 1 to 10.'; else out.capacity = Math.floor(cap);
    for (const day of DAYS) {
      const ranges = (r.weekly || {})[day]; if (!ranges || !ranges.length) continue;
      if (!Array.isArray(ranges) || ranges.length > 6) { errors[id] = `Too many time ranges on ${day}.`; continue; }
      const clean = ranges.map(x => [String(x?.[0]), String(x?.[1])]);
      if (clean.some(([a, b]) => !HHMM.test(a) || !HHMM.test(b) || toMin(a) >= toMin(b))) { errors[id] = `Check the times on ${day} (start must be before end, format HH:MM).`; continue; }
      clean.sort((x, y) => toMin(x[0]) - toMin(y[0]));
      if (clean.some((x, i) => i && toMin(x[0]) < toMin(clean[i - 1][1]))) { errors[id] = `Time ranges overlap on ${day}.`; continue; }
      out.weekly[day] = clean;
    }
    v.resources[id] = out;
  }
  const closed = Array.isArray(input.closedDates) ? input.closedDates : [];
  if (closed.length > 300 || !closed.every(validDate)) errors.closedDates = 'Closed dates must be real dates (YYYY-MM-DD), at most 300.'; else v.closedDates = [...new Set(closed)].sort();
  if (v.enabled && !errors.slotMinutes && !RESOURCES.some(id => Object.keys(v.resources[id].weekly).length && v.resources[id].departments.length))
    errors.enabled = 'Add working hours for at least one doctor before switching the calendar on.';
  return { ok: Object.keys(errors).length === 0, errors, value: v };
}

/** Start times a doctor works on a calendar date (ignores bookings). */
export function slotTimes(settings, resource, date) {
  const day = DAYS[new Date(date + 'T00:00:00Z').getUTCDay()];
  const out = [];
  for (const [a, b] of settings.resources[resource]?.weekly?.[day] || [])
    for (let m = toMin(a); m + settings.slotMinutes <= toMin(b); m += settings.slotMinutes) out.push(toHHMM(m));
  return out;
}
const nowEAT = (now) => new Date(now.getTime() + TZ_OFFSET_MIN * 60000).toISOString();
const addDays = (iso, n) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/** What a PATIENT may book: open slots for a department/doctor on a date. `day` is the stored bookings document. */
export function computeAvailability(settings, { department, doctor, date, now = new Date(), day = null }) {
  const today = todayEAT(now);
  const base = { date, enabled: settings.enabled, slots: [] };
  if (!settings.enabled || !validDate(date) || date < today || date > addDays(today, settings.maxDaysAhead) || settings.closedDates.includes(date)) return { ...base, closed: true };
  const nowIso = nowEAT(now); const earliest = Math.ceil((toMin(nowIso.slice(11, 16)) + settings.minLeadHours * 60));
  const pool = RESOURCES.filter(id => settings.resources[id].departments.includes(department) && (doctor === 'any' || doctor === id));
  const byTime = new Map();
  for (const id of pool) {
    const cap = settings.resources[id].capacity;
    for (const t of slotTimes(settings, id, date)) {
      if (date === today && toMin(t) < earliest) continue;
      const taken = (day?.slots?.[`${id}|${t}`] || []).length;
      const e = byTime.get(t) || { time: t, resources: [] };
      if (taken < cap) e.resources.push(id);
      byTime.set(t, e);
    }
  }
  const slots = [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time)).map(e => ({ time: e.time, available: e.resources.length > 0, resources: e.resources }));
  return { ...base, closed: false, slots };
}

/** What STAFF see for a day: every doctor's slots with who is booked in them. */
export function daySchedule(settings, date, day) {
  return RESOURCES.map(id => ({
    resource: id, capacity: settings.resources[id].capacity, closed: settings.closedDates.includes(date),
    slots: settings.closedDates.includes(date) ? [] : slotTimes(settings, id, date).map(t => ({ time: t, booked: day?.slots?.[`${id}|${t}`] || [] })),
  }));
}

/** Holds one place in a slot. Re-reads after writing, so two near-simultaneous patients cannot both keep the last place. */
export async function reserveSlot(store, { resource, date, time, id, capacity }) {
  const key = `${resource}|${time}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const doc = (await store.get('day/' + date)) || { slots: {} };
    const list = doc.slots[key] || [];
    if (list.includes(id)) return { ok: true };
    if (list.length >= capacity) return { ok: false, reason: 'taken' };
    doc.slots[key] = [...list, id];
    await store.set('day/' + date, doc);
    const check = (await store.get('day/' + date)) || { slots: {} };
    const now = check.slots[key] || [];
    if (now.includes(id)) {
      if (now.length <= capacity) return { ok: true };
      check.slots[key] = now.filter(x => x !== id); await store.set('day/' + date, check);   // lost the race: give the place back
      return { ok: false, reason: 'taken' };
    }
  }
  return { ok: false, reason: 'taken' };
}
export async function releaseSlot(store, { resource, date, time, id }) {
  const doc = await store.get('day/' + date); if (!doc) return;
  const key = `${resource}|${time}`; const list = (doc.slots[key] || []).filter(x => x !== id);
  if (list.length) doc.slots[key] = list; else delete doc.slots[key];
  await store.set('day/' + date, doc);
}
export const periodOf = (time) => (time < '12:00' ? 'morning' : 'afternoon');
export async function purgeDays(store, now = new Date()) {
  const today = todayEAT(now); let n = 0;
  for (const k of await store.list('day/')) if (k.slice(4) < today) { await store.delete(k); n++; }
  return n;
}
