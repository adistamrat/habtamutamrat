import { handleSubmission } from '../lib/submit.mjs';
import { validateAppointment } from '../lib/validate.mjs';
import { loadSettings, computeAvailability, reserveSlot, releaseSlot } from '../lib/availability.mjs';

export default (req, context, deps) => handleSubmission(req, context, {
  scope: 'appointment', prefix: 'A', type: 'appointment',
  thanksPage: '/thank-you.html', errorPage: '/appointment.html',
  loadContext: (store) => loadSettings(store),
  validate: (body, now, settings) => validateAppointment(body, now, { calendar: !!settings?.enabled }),
  // Calendar mode: pick a doctor with a free place at the chosen time and hold it.
  reserve: async (v, { store, now, id, ctx }) => {
    if (!ctx?.enabled) return { extra: {} };
    const day = await store.get('day/' + v.appointmentDate);
    const a = computeAvailability(ctx, { department: v.clinicalDepartment, doctor: v.targetDoctor, date: v.appointmentDate, now, day });
    const slot = a.slots.find(s => s.time === v.slotTime && s.available);
    if (!slot) return { error: 'slot_taken', status: 409 };
    for (const resource of slot.resources) {
      const r = await reserveSlot(store, { resource, date: v.appointmentDate, time: v.slotTime, id, capacity: ctx.resources[resource].capacity });
      if (r.ok) return { extra: { slot: { resource, date: v.appointmentDate, time: v.slotTime } }, held: { resource, date: v.appointmentDate, time: v.slotTime, id } };
    }
    return { error: 'slot_taken', status: 409 };
  },
  release: (held, { store }) => releaseSlot(store, held),
  build: (v, extra) => ({
    patient: { name: v.patientName, phone: v.patientPhone, email: v.patientEmail, lang: v.lang, smsConsent: v.smsConsent, ...(v.smsConsent ? { smsConsentAt: new Date().toISOString() } : {}) },
    request: { clinicalDepartment: v.clinicalDepartment, targetDoctor: extra.slot ? extra.slot.resource : v.targetDoctor, appointmentDate: v.appointmentDate, preferredTime: v.preferredTime, patientSymptoms: v.patientSymptoms, ...(extra.slot ? { slot: extra.slot } : {}) },
  }),
}, deps);
export const config = { path: '/api/appointments' };
