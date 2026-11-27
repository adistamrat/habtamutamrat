import { DEPARTMENTS, DOCTORS, TIMES, INQUIRY, LIMITS, TZ_OFFSET_MIN } from './config.mjs';

// Remove control characters, trim, and cap the length.
export function clean(v, max = 200, { keepNewlines = false } = {}) {
  if (typeof v !== 'string') return '';
  let s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E]/g, '');
  if (!keepNewlines) s = s.replace(/[\r\n\t]+/g, ' ');
  else s = s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim().slice(0, max);
}

const NAME_RE = /^[\p{L}\p{M}\s.'\u2019-]{2,80}$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizePhone(raw) {
  const digits = clean(raw, 30).replace(/[\s().-]/g, '').replace(/^\+/, '');
  const local = digits.replace(/^(251|0)/, '');
  return /^[79]\d{8}$/.test(local) ? '+251' + local : null;
}

export const todayEAT = (now = new Date()) => new Date(now.getTime() + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function addDays(iso, n) { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

const truthy = (v) => v === true || v === 'true' || v === 'on' || v === 'yes' || v === '1' || v === 1;

/** Spam signals shared by both forms. Returns 'spam' or null. */
export function spamCheck(body) {
  if (clean(String(body['bot-field'] ?? ''), 50)) return 'honeypot';
  // Only enforced when the page reports a fill time (forms posted without JavaScript do not).
  if (body.elapsedMs !== undefined && body.elapsedMs !== '') {
    const t = Number(body.elapsedMs);
    if (!Number.isFinite(t) || t < LIMITS.minFillMs) return 'too_fast';
  }
  return null;
}

export function validateAppointment(body, now = new Date(), opts = null) {
  const calendar = !!(opts && opts.calendar);
  const e = {};
  const name = clean(body.patientName, 80);
  if (!NAME_RE.test(name)) e.patientName = 'Please enter your full name (at least 2 letters).';
  const phone = normalizePhone(body.patientPhone);
  if (!phone) e.patientPhone = 'Enter a valid Ethiopian mobile number: 9 digits starting with 9 or 7.';
  const email = clean(body.patientEmail, 120);
  if (email && !EMAIL_RE.test(email)) e.patientEmail = 'Enter a valid email address, or leave this empty.';
  const department = clean(body.clinicalDepartment, 30);
  if (!DEPARTMENTS.includes(department)) e.clinicalDepartment = 'Please choose a department.';
  const doctor = clean(body.targetDoctor, 30) || 'any';
  if (!DOCTORS.includes(doctor)) e.targetDoctor = 'Please choose a specialist.';
  const date = clean(body.appointmentDate, 10);
  const today = todayEAT(now);
  if (!validDate(date)) e.appointmentDate = 'Please choose a date.';
  else if (date < today) e.appointmentDate = 'Please choose today or a future date.';
  else if (date > addDays(today, LIMITS.maxDaysAhead)) e.appointmentDate = 'Please choose a date within the next 90 days.';
  let time = clean(body.preferredTime, 20);
  const slotTime = clean(body.slotTime, 5);
  if (calendar) {                         // calendar mode: the patient picks a real slot; morning/afternoon is derived from it
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slotTime)) e.slotTime = 'Please choose a time slot.';
    else time = slotTime < '12:00' ? 'morning' : 'afternoon';
  } else if (!TIMES.includes(time)) e.preferredTime = 'Please choose a time of day.';
  const smsConsent = truthy(body.smsConsent);
  const lang = clean(body.lang, 2) === 'am' ? 'am' : 'en';
  const reason = clean(body.patientSymptoms, 400, { keepNewlines: true });
  if (!truthy(body.consent)) e.consent = 'Please tick the box to continue.';
  return { ok: Object.keys(e).length === 0, errors: e, value: { patientName: name, patientPhone: phone, patientEmail: email, clinicalDepartment: department, targetDoctor: doctor, appointmentDate: date, preferredTime: time, slotTime: calendar ? slotTime : '', patientSymptoms: reason, smsConsent, lang } };
}

export function validateContact(body) {
  const e = {};
  const category = clean(body.inquiryType, 20);
  if (!INQUIRY.includes(category)) e.inquiryType = 'Please choose a topic.';
  const name = clean(body.fullName, 80);
  if (!NAME_RE.test(name)) e.fullName = 'Please enter your full name (at least 2 letters).';
  const email = clean(body.email, 120);
  if (!EMAIL_RE.test(email)) e.email = 'Enter a valid email address.';
  const phoneRaw = clean(body.phone, 30);
  const phone = phoneRaw ? normalizePhone(phoneRaw) : '';
  if (phoneRaw && !phone) e.phone = 'Enter a valid Ethiopian mobile number, or leave this empty.';
  const message = clean(body.message, 1000, { keepNewlines: true });
  if (message.length < 10) e.message = 'Please write a message (at least 10 characters).';
  const extras = {
    insuranceProvider: clean(body.insuranceProvider, 100),
    invoiceNumber: clean(body.invoiceNumber, 60),
    referringDoctor: clean(body.referringDoctor, 100),
    referringFacility: clean(body.referringFacility, 100),
  };
  if (category === 'referral' && !extras.referringDoctor) e.referringDoctor = 'Please enter the referring physician.';
  if (!truthy(body.consent)) e.consent = 'Please tick the box to continue.';
  return { ok: Object.keys(e).length === 0, errors: e, value: { inquiryType: category, fullName: name, email, phone: phone || '', message, ...extras } };
}
