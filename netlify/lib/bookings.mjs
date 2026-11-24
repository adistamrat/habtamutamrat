import { RESOURCES, slotTimes, reserveSlot, releaseSlot, periodOf } from './availability.mjs';

const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/** Cancelling frees the place; re-opening a cancelled request needs the place to still be free. */
export async function syncSlotForStatus(store, rec, newStatus, settings) {
  const sl = rec.type === 'appointment' && rec.request?.slot;
  if (!sl || newStatus === rec.status) return {};
  if (newStatus === 'cancelled') { await releaseSlot(store, { ...sl, id: rec.id }); return {}; }
  if (rec.status === 'cancelled') {
    const r = await reserveSlot(store, { ...sl, id: rec.id, capacity: settings.resources[sl.resource]?.capacity || 1 });
    if (!r.ok) return { error: 'slot_taken' };
  }
  return {};
}

/** Staff move an appointment to another doctor / date / time that exists in the schedule and has room. */
export async function reschedule(store, rec, target, settings) {
  if (rec.type !== 'appointment') return { error: 'not_an_appointment' };
  if (!settings.enabled) return { error: 'calendar_off' };
  const { doctor, date, time } = target || {};
  if (!RESOURCES.includes(doctor) || !validDate(date) || settings.closedDates.includes(date) || !slotTimes(settings, doctor, date).includes(time)) return { error: 'not_in_schedule' };
  const old = rec.request.slot;
  if (old && old.resource === doctor && old.date === date && old.time === time) return { error: 'same_slot' };
  const r = await reserveSlot(store, { resource: doctor, date, time, id: rec.id, capacity: settings.resources[doctor].capacity });
  if (!r.ok) return { error: 'slot_taken' };
  if (old && rec.status !== 'cancelled') await releaseSlot(store, { ...old, id: rec.id });
  const from = old ? `${old.date} ${old.time}` : `${rec.request.appointmentDate} (${rec.request.preferredTime})`;
  rec.request.slot = { resource: doctor, date, time };
  rec.request.targetDoctor = doctor; rec.request.appointmentDate = date; rec.request.preferredTime = periodOf(time);
  return { from, to: `${date} ${time}` };
}
