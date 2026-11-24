/* Staff dashboard. All patient text is inserted with textContent, never as HTML. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const HDR = { 'Content-Type': 'application/json', 'X-Requested-With': 'drh-admin' };
  const DEPT = { orthopedics: 'Orthopedic Surgery & Joint Arthroplasty', trauma: 'Trauma & Emergency', rehab: 'Physical Medicine & Rehabilitation' };
  const DOC = { any: 'First available specialist', 'dr-habtamu': 'Dr. Habtamu Tamrat Derilo', 'dr-matiyas': 'Dr. Matiyas Seid', 'dr-yonatan': 'Dr. Yonatan Gebre' };
  const TIME = { morning: 'Morning', afternoon: 'Afternoon' };
  const TOPIC = { general: 'General inquiry', billing: 'Billing & insurance', referral: 'Physician referral' };
  const STATUS = ['new', 'contacted', 'confirmed', 'cancelled', 'completed'];

  let items = [], type = '', timer = null;
  const open = new Set();

  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    kids.flat(Infinity).forEach(c => c != null && n.append(c));
    return n;
  };
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short' });
  const phoneOk = (p) => /^\+251[79]\d{8}$/.test(p || '');
  const fmtPhone = (p) => (phoneOk(p) ? p.replace(/^\+251(\d{3})(\d{3})(\d{3})$/, '+251 $1 $2 $3') : p || '');

  async function api(method, url, body) {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: HDR, body: body ? JSON.stringify(body) : undefined });
    let json = {}; try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, json };
  }

  function show(which) {
    $('loginCard').hidden = which !== 'login';
    $('dash').hidden = which !== 'dash';
    $('topActions').hidden = which !== 'dash';
    if (which === 'login') $('pw').focus();
  }
  function fatal(msg) { show('none'); const f = $('fatal'); f.textContent = msg; f.hidden = false; }

  /* ---------------------------------------------------- data */
  async function load() {
    const q = new URLSearchParams(); if (type) q.set('type', type); if ($('statusFilter').value) q.set('status', $('statusFilter').value);
    const { status, json } = await api('GET', '/api/admin/requests?' + q);
    if (status === 401) { stop(); return show('login'); }
    if (status === 503) return fatal(json.error === 'not_configured' ? 'The dashboard is not set up yet: add ADMIN_PASSWORD and SESSION_SECRET in the Netlify settings.' : 'The storage service is unavailable. Try again in a few minutes.');
    if (!json.ok) return fatal('Could not load requests.');
    items = json.items; render(json.counts);
    $('updated').textContent = 'Updated ' + new Date().toLocaleTimeString('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit' });
  }
  const start = () => { stop(); timer = setInterval(() => { if (!document.hidden) load(); }, 60000); };
  const stop = () => { if (timer) clearInterval(timer); timer = null; };

  /* ---------------------------------------------------- render */
  function render(counts) {
    const st = $('stats'); st.replaceChildren(
      ...[['New', counts.new], ['Appointments', items.filter(i => i.type === 'appointment').length], ['Messages', items.filter(i => i.type === 'message').length], ['Confirmed', items.filter(i => i.status === 'confirmed').length], ['Total stored', counts.total]]
        .map(([l, n]) => el('div', { class: 'stat' }, el('b', { text: String(n) }), el('span', { text: l }))));
    const term = $('search').value.trim().toLowerCase();
    const shown = items.filter(i => !term || [i.id, i.patient?.name, i.patient?.phone, i.sender?.name, i.sender?.email].some(v => (v || '').toLowerCase().includes(term)));
    $('empty').hidden = shown.length > 0;
    $('list').replaceChildren(...shown.map(card));
  }

  function card(r) {
    const isA = r.type === 'appointment';
    const name = isA ? r.patient.name : r.sender.name;
    const sum = el('summary', {},
      el('span', { class: 'who', text: name }),
      el('span', { class: 'badge s-' + r.status, text: r.status }),
      el('span', { class: 'meta', text: isA
        ? `${r.id} · ${DEPT[r.request.clinicalDepartment] || r.request.clinicalDepartment} · ${r.request.appointmentDate} (${TIME[r.request.preferredTime] || ''})`
        : `${r.id} · ${TOPIC[r.message.inquiryType] || r.message.inquiryType}` }));

    const field = (l, v) => v ? [el('dt', { text: l }), el('dd', { text: v })] : [];
    const grid = el('dl', { class: 'grid' }, isA ? [
      field('Received', when(r.createdAt)), field('Phone', fmtPhone(r.patient.phone)), field('Email', r.patient.email),
      field('Department', DEPT[r.request.clinicalDepartment]), field('Specialist', DOC[r.request.targetDoctor]),
      field('Preferred date', r.request.appointmentDate), field('Preferred time', TIME[r.request.preferredTime]), field('Reason given', r.request.patientSymptoms),
    ] : [
      field('Received', when(r.createdAt)), field('Email', r.sender.email), field('Phone', fmtPhone(r.sender.phone)),
      field('Topic', TOPIC[r.message.inquiryType]), field('Message', r.message.message),
      field('Insurance provider', r.message.insuranceProvider), field('Invoice / patient no.', r.message.invoiceNumber),
      field('Referring physician', r.message.referringDoctor), field('Referring facility', r.message.referringFacility),
    ]);

    const quick = el('div', { class: 'quick' });
    const ph = isA ? r.patient.phone : r.sender.phone, mail = isA ? r.patient.email : r.sender.email;
    if (phoneOk(ph)) {
      quick.append(el('a', { class: 'btn ghost', href: 'tel:' + ph, text: 'Call' }),
        el('a', { class: 'btn ghost', href: 'https://wa.me/' + ph.slice(1), target: '_blank', rel: 'noopener noreferrer', text: 'WhatsApp' }));
    }
    if (mail) quick.append(el('a', { class: 'btn ghost', href: 'mailto:' + encodeURIComponent(mail).replace('%40', '@'), text: 'Email' }));

    const sel = el('select', { id: 's-' + r.id, 'aria-label': 'Status' }, STATUS.map(s => el('option', { value: s, text: s[0].toUpperCase() + s.slice(1), ...(s === r.status ? { selected: '' } : {}) })));
    const note = el('textarea', { id: 'n-' + r.id, rows: '2', maxlength: '500', placeholder: 'Add a private note (for example: called, confirmed Tuesday 10:00)' });
    const msg = el('p', { class: 'muted', role: 'status' });
    const save = el('button', { class: 'btn', type: 'button', text: 'Save', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true; msg.textContent = 'Saving...';
      const body = { status: sel.value }; if (note.value.trim()) body.note = note.value.trim();
      const { status, json } = await api('PATCH', '/api/admin/requests/' + r.id, body);
      b.disabled = false;
      if (status === 401) return show('login');
      if (!json.ok) { msg.textContent = 'Could not save. Try again.'; return; }
      msg.textContent = 'Saved.'; load();
    } });
    const del = el('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: async () => {
      if (!confirm('Delete ' + r.id + ' permanently? This cannot be undone.')) return;
      const { json } = await api('DELETE', '/api/admin/requests/' + r.id);
      if (json.ok) load(); else msg.textContent = 'Could not delete.';
    } });

    const log = el('ul', { class: 'log' },
      r.history.map(h => el('li', { text: `${when(h.at)}: status ${h.status} (${h.by})` })),
      r.notes.map(n => el('li', { text: `${when(n.at)}: note: ${n.text}` })),
      r.notified && Object.values(r.notified).some(v => v !== 'skipped') ? el('li', { text: 'Alerts: ' + Object.entries(r.notified).map(([k, v]) => `${k} ${v}`).join(', ') }) : null);

    const d = el('details', { class: 'req', 'data-id': r.id }, sum,
      el('div', { class: 'body' }, grid, quick,
        el('div', { class: 'row' }, el('div', {}, el('label', { for: 's-' + r.id, text: 'Status' }), sel), el('div', {}, el('label', { for: 'n-' + r.id, text: 'Note' }), note), save, del),
        msg, log));
    if (open.has(r.id)) d.open = true;
    d.addEventListener('toggle', () => { d.open ? open.add(r.id) : open.delete(r.id); });
    return d;
  }

  /* ---------------------------------------------------- csv */
  const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function exportCsv() {
    const head = ['Reference', 'Type', 'Status', 'Received (Addis Ababa)', 'Name', 'Phone', 'Email', 'Department / topic', 'Specialist', 'Preferred date', 'Preferred time', 'Reason / message', 'Notes'];
    const rows = items.map(r => r.type === 'appointment'
      ? [r.id, 'appointment', r.status, when(r.createdAt), r.patient.name, r.patient.phone, r.patient.email, DEPT[r.request.clinicalDepartment], DOC[r.request.targetDoctor], r.request.appointmentDate, TIME[r.request.preferredTime], r.request.patientSymptoms, r.notes.map(n => n.text).join(' | ')]
      : [r.id, 'message', r.status, when(r.createdAt), r.sender.name, r.sender.phone, r.sender.email, TOPIC[r.message.inquiryType], '', '', '', r.message.message, r.notes.map(n => n.text).join(' | ')]);
    const csv = '\uFEFF' + [head, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: 'requests-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.append(a); a.click(); a.remove();
  }

  /* ---------------------------------------------------- events */
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('loginMsg'); m.hidden = true;
    const { status, json } = await api('POST', '/api/admin/session', { password: $('pw').value });
    if (status === 200) { $('pw').value = ''; show('dash'); await load(); start(); return; }
    m.textContent = status === 429 ? 'Too many wrong attempts. Wait 15 minutes and try again.'
      : status === 503 ? 'The dashboard is not set up yet: add ADMIN_PASSWORD and SESSION_SECRET in the Netlify settings.'
      : 'Wrong password.';
    m.hidden = false;
  });
  $('logoutBtn').addEventListener('click', async () => { await api('DELETE', '/api/admin/session'); stop(); items = []; show('login'); });
  $('refreshBtn').addEventListener('click', load);
  $('csvBtn').addEventListener('click', exportCsv);
  $('statusFilter').addEventListener('change', load);
  $('search').addEventListener('input', () => render({ new: items.filter(i => i.status === 'new').length, total: items.length }));
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    type = b.dataset.type; document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', String(x === b))); load();
  }));

  (async function init() {
    const { status, json } = await api('GET', '/api/admin/session');
    if (status === 200) { show('dash'); await load(); start(); }
    else if (status === 503) fatal('The dashboard is not set up yet: add ADMIN_PASSWORD and SESSION_SECRET in the Netlify settings.');
    else show('login');
  })();
})();
