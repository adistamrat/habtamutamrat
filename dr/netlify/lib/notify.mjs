import { env } from './config.mjs';
import { siteUrl } from './http.mjs';

const LABEL = { orthopedics: 'Orthopedic Surgery', trauma: 'Trauma & Emergency', rehab: 'Rehabilitation' };

export function buildMessage(rec, full) {
  const dash = siteUrl() + '/admin.html';
  if (rec.type === 'appointment') {
    const r = rec.request;
    const head = `New appointment request ${rec.id}\n${LABEL[r.clinicalDepartment] || r.clinicalDepartment}, ${r.appointmentDate} (${r.preferredTime})`;
    const body = full ? `\nName: ${rec.patient.name}\nPhone: ${rec.patient.phone}${r.patientSymptoms ? '\nReason: ' + r.patientSymptoms : ''}` : '';
    return `${head}${body}\nOpen the dashboard: ${dash}`;
  }
  const m = rec.message;
  const body = full ? `\nFrom: ${rec.sender.name} <${rec.sender.email}>\n${m.message}` : '';
  return `New website message ${rec.id} (${m.inquiryType})${body}\nOpen the dashboard: ${dash}`;
}

async function post(fetchImpl, url, init) {
  const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
}

/** Sends the optional staff alerts. Never throws: a failed alert must not lose the request. */
export async function notify(rec, { fetchImpl = fetch } = {}) {
  const out = { telegram: 'skipped', email: 'skipped' };
  const full = env('NOTIFY_DETAIL', 'minimal') === 'full'; // minimal = no patient details leave the hospital's own dashboard
  const text = buildMessage(rec, full);
  const jobs = [];

  const token = env('TELEGRAM_BOT_TOKEN'), chat = env('TELEGRAM_CHAT_ID');
  if (token && chat) {
    jobs.push(post(fetchImpl, `https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    }).then(() => { out.telegram = 'sent'; }, () => { out.telegram = 'failed'; }));
  }

  const key = env('RESEND_API_KEY'), to = env('NOTIFY_EMAIL_TO');
  if (key && to) {
    jobs.push(post(fetchImpl, 'https://api.resend.com/emails', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        from: env('NOTIFY_EMAIL_FROM', 'Dr. Habtamu Hospital <onboarding@resend.dev>'),
        to: to.split(',').map(s => s.trim()).filter(Boolean),
        subject: rec.type === 'appointment' ? `New appointment request ${rec.id}` : `New website message ${rec.id}`,
        text,
      }),
    }).then(() => { out.email = 'sent'; }, () => { out.email = 'failed'; }));
  }
  await Promise.all(jobs);
  return out;
}
