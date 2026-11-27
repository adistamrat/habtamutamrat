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
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const EVENT = { received: 'Request received', confirmed: 'Appointment confirmed', rescheduled: 'Appointment moved', cancelled: 'Appointment cancelled', reminder: 'Reminder (day before)' };
  const NOT_SET = 'The dashboard is not set up yet: add SESSION_SECRET (and ADMIN_PASSWORD) in the Netlify settings.';

  const S = { me: null, view: 'requests', items: [], type: '', counts: { new: 0, total: 0 }, sms: null, timer: null };
  const open = new Set();

  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'value') n.value = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
    }
    kids.flat(Infinity).forEach(c => c != null && c !== false && n.append(c));
    return n;
  };
  // Like replaceChildren, but accepts arrays and skips null/false (the native method would print "[object ...]" / "null").
  const put = (node, ...kids) => node.replaceChildren(...kids.flat(Infinity).filter(c => c != null && c !== false));
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short' });
  const todayEAT = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const addDays = (iso, n) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const phoneOk = (p) => /^\+251[79]\d{8}$/.test(p || '');
  const fmtPhone = (p) => (phoneOk(p) ? p.replace(/^\+251(\d{3})(\d{3})(\d{3})$/, '+251 $1 $2 $3') : p || '');
  const isAdmin = () => S.me && S.me.role === 'admin';
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  async function api(method, url, body) {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: HDR, body: body ? JSON.stringify(body) : undefined });
    let json = {}; try { json = await res.json(); } catch { /* empty */ }
    if (res.status === 401 && url !== '/api/admin/session' && !url.includes('/password')) signedOut();
    if (res.status === 403 && json.error === 'password_change_required') showOnly('mustChange');
    return { status: res.status, json };
  }

  /* ---------------------------------------------------- screens */
  function showOnly(which) {
    for (const id of ['loginCard', 'mustChange', 'app']) $(id).hidden = id !== which;
    $('topActions').hidden = which !== 'app'; $('fatal').hidden = true; stop();
    if (which === 'loginCard') $('un').focus();
  }
  const fatal = (msg) => { showOnly('none'); $('fatal').textContent = msg; $('fatal').hidden = false; };
  function signedOut() { S.me = null; showOnly('loginCard'); }

  async function enter(user) {
    S.me = user;
    if (user.mustChangePassword) return showOnly('mustChange');
    $('who').textContent = `${user.name} (${user.role})`;
    showOnly('app'); await go('requests'); start();
  }
  function buildNav() {
    const tabs = [['requests', 'Requests'], ['calendar', 'Calendar'], ['availability', 'Availability'], ...(isAdmin() ? [['team', 'Team'], ['activity', 'Activity']] : []), ['account', 'My account']];
    $('nav').replaceChildren(...tabs.map(([v, label]) => el('button', { type: 'button', 'data-v': v, 'aria-current': S.view === v ? 'page' : undefined, onclick: () => go(v) },
      label, v === 'requests' && S.counts.new ? el('span', { class: 'count', text: String(S.counts.new) }) : null)));
  }
  async function go(view) {
    S.view = view; buildNav();
    const v = $('view'); v.replaceChildren(el('p', { class: 'muted', text: 'Loading...' }));
    await ({ requests: viewRequests, calendar: viewCalendar, availability: viewAvailability, team: viewTeam, activity: viewActivity, account: viewAccount })[view](v);
  }
  const start = () => { stop(); S.timer = setInterval(() => { if (!document.hidden && S.view === 'requests' && !document.activeElement?.closest?.('.req[open]')) loadRequests(); }, 60000); };
  const stop = () => { if (S.timer) clearInterval(S.timer); S.timer = null; };

  /* ---------------------------------------------------- requests */
  async function loadRequests() {
    const q = new URLSearchParams(); if (S.type) q.set('type', S.type); const sf = $('statusFilter'); if (sf && sf.value) q.set('status', sf.value);
    const [{ status, json }, smsRes] = await Promise.all([api('GET', '/api/admin/requests?' + q), api('GET', '/api/admin/sms')]);
    if (status === 503) return fatal(json.error === 'not_configured' ? NOT_SET : 'The storage service is unavailable. Try again in a few minutes.');
    if (!json.ok) { if (status !== 401 && status !== 403) fatal('Could not load requests.'); return; }
    S.items = json.items; S.counts = json.counts; S.sms = smsRes.json.ok ? smsRes.json : null;
    if (S.view === 'requests') { renderList(); buildNav(); const u = $('updated'); if (u) u.textContent = 'Updated ' + new Date().toLocaleTimeString('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit' }); }
  }
  async function viewRequests(v) {
    const status = el('select', { id: 'statusFilter', 'aria-label': 'Status', onchange: loadRequests }, el('option', { value: '', text: 'Every status' }), STATUS.map(s => el('option', { value: s, text: cap(s) })));
    const tabs = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Request type' });
    [['', 'All'], ['appointment', 'Appointments'], ['message', 'Messages']].forEach(([t, l]) => tabs.append(el('button', { type: 'button', role: 'tab', 'aria-selected': String(S.type === t), onclick: (e) => { S.type = t; tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b === e.currentTarget))); loadRequests(); } }, l)));
    v.replaceChildren(el('div', { class: 'stats', id: 'stats' }),
      el('div', { class: 'filters' }, tabs, status, el('input', { id: 'search', type: 'search', placeholder: 'Search name, phone or reference', 'aria-label': 'Search', oninput: renderList }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Refresh', onclick: loadRequests }), el('button', { class: 'btn ghost', type: 'button', text: 'Export CSV', onclick: exportCsv }), el('span', { class: 'updated', id: 'updated' })),
      el('div', { id: 'smsBanner' }), el('p', { class: 'muted', id: 'empty', hidden: true, text: 'No requests match.' }), el('div', { id: 'list', class: 'list' }));
    await loadRequests();
  }
  function renderList() {
    const items = S.items, term = ($('search')?.value || '').trim().toLowerCase();
    $('stats').replaceChildren(...[['New', S.counts.new], ['Appointments', items.filter(i => i.type === 'appointment').length], ['Messages', items.filter(i => i.type === 'message').length], ['Confirmed', items.filter(i => i.status === 'confirmed').length], ['Total stored', S.counts.total]]
      .map(([l, n]) => el('div', { class: 'stat' }, el('b', { text: String(n) }), el('span', { text: l }))));
    const m = S.sms;
    put($('smsBanner'), m ? el('div', { class: 'banner' + (m.mode !== 'off' && m.provider !== 'none' ? ' ok' : ''), text:
      m.mode === 'off' ? 'Text messages (SMS) are switched off. You can still copy a ready-made message and send it by WhatsApp.'
      : m.provider === 'none' ? 'SMS is prepared but no provider is connected yet. Messages wait here as drafts; you can copy them to WhatsApp.'
      : `SMS: ${m.mode === 'queue' ? 'staff approve each message' : 'sent automatically'} (provider: ${m.provider}). Sent today: ${m.sentToday} of ${m.dailyLimit}.` }) : null);
    const shown = items.filter(i => !term || [i.id, i.patient?.name, i.patient?.phone, i.sender?.name, i.sender?.email].some(x => (x || '').toLowerCase().includes(term)));
    $('empty').hidden = shown.length > 0;
    $('list').replaceChildren(...shown.map(card));
  }

  function card(r) {
    const isA = r.type === 'appointment', name = isA ? r.patient.name : r.sender.name, slot = isA && r.request.slot;
    const sum = el('summary', {}, el('span', { class: 'who', text: name }), el('span', { class: 'badge s-' + r.status, text: r.status }),
      el('span', { class: 'meta', text: isA ? `${r.id} · ${DEPT[r.request.clinicalDepartment] || r.request.clinicalDepartment} · ${r.request.appointmentDate} ${slot ? slot.time : '(' + (TIME[r.request.preferredTime] || '') + ')'}` : `${r.id} · ${TOPIC[r.message.inquiryType] || r.message.inquiryType}` }));
    const field = (l, val) => val ? [el('dt', { text: l }), el('dd', { text: val })] : [];
    const grid = el('dl', { class: 'grid' }, isA ? [
      field('Received', when(r.createdAt)), field('Phone', fmtPhone(r.patient.phone)), field('Email', r.patient.email),
      field('Department', DEPT[r.request.clinicalDepartment]), field('Specialist', DOC[r.request.targetDoctor]),
      field('Date', r.request.appointmentDate), field('Time', slot ? slot.time : TIME[r.request.preferredTime]), field('Reason given', r.request.patientSymptoms),
      field('Text messages', r.patient.smsConsent ? 'Patient agreed (' + (r.patient.lang === 'am' ? 'Amharic' : 'English') + ')' : 'Patient did not agree'),
    ] : [
      field('Received', when(r.createdAt)), field('Email', r.sender.email), field('Phone', fmtPhone(r.sender.phone)), field('Topic', TOPIC[r.message.inquiryType]), field('Message', r.message.message),
      field('Insurance provider', r.message.insuranceProvider), field('Invoice / patient no.', r.message.invoiceNumber), field('Referring physician', r.message.referringDoctor), field('Referring facility', r.message.referringFacility),
    ]);
    const quick = el('div', { class: 'quick' });
    const ph = isA ? r.patient.phone : r.sender.phone, mail = isA ? r.patient.email : r.sender.email;
    if (phoneOk(ph)) quick.append(el('a', { class: 'btn ghost', href: 'tel:' + ph, text: 'Call' }), el('a', { class: 'btn ghost', href: 'https://wa.me/' + ph.slice(1), target: '_blank', rel: 'noopener noreferrer', text: 'WhatsApp' }));
    if (mail) quick.append(el('a', { class: 'btn ghost', href: 'mailto:' + encodeURIComponent(mail).replace('%40', '@'), text: 'Email' }));

    const sel = el('select', { id: 's-' + r.id, 'aria-label': 'Status' }, STATUS.map(s => el('option', { value: s, text: cap(s), selected: s === r.status })));
    const note = el('textarea', { id: 'n-' + r.id, rows: '2', maxlength: '500', placeholder: 'Add a private note (for example: called, confirmed Tuesday 10:00)' });
    const msg = el('p', { class: 'muted', role: 'status' });
    const save = el('button', { class: 'btn', type: 'button', text: 'Save', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true; msg.textContent = 'Saving...';
      const body = {}; if (sel.value !== r.status) body.status = sel.value; if (note.value.trim()) body.note = note.value.trim();
      if (!Object.keys(body).length) { b.disabled = false; msg.textContent = 'Nothing to save.'; return; }
      const { json } = await api('PATCH', '/api/admin/requests/' + r.id, body); b.disabled = false;
      if (!json.ok) { msg.textContent = json.message || 'Could not save. Try again.'; return; }
      msg.textContent = 'Saved.'; loadRequests();
    } });
    const del = isAdmin() ? el('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: async () => {
      if (!confirm('Delete ' + r.id + ' permanently? This cannot be undone.')) return;
      const { json } = await api('DELETE', '/api/admin/requests/' + r.id); if (json.ok) loadRequests(); else msg.textContent = 'Could not delete.';
    } }) : null;

    const log = el('ul', { class: 'log' },
      r.history.map(h => el('li', { text: `${when(h.at)}: ${h.rescheduled ? `moved ${h.rescheduled.from} to ${h.rescheduled.to}` : 'status ' + h.status} (${h.by})` })),
      r.notes.map(n => el('li', { text: `${when(n.at)}: note: ${n.text} (${n.by})` })),
      r.notified && Object.values(r.notified).some(x => x !== 'skipped') ? el('li', { text: 'Alerts: ' + Object.entries(r.notified).map(([k, x]) => `${k} ${x}`).join(', ') }) : null);

    const d = el('details', { class: 'req', 'data-id': r.id }, sum, el('div', { class: 'body' }, grid, quick,
      el('div', { class: 'row' }, el('div', {}, el('label', { for: 's-' + r.id, text: 'Status' }), sel), el('div', {}, el('label', { for: 'n-' + r.id, text: 'Note' }), note), save, del),
      msg, isA ? reschedulePanel(r) : null, isA ? smsPanel(r) : null, log));
    if (open.has(r.id)) d.open = true;
    d.addEventListener('toggle', () => { d.open ? open.add(r.id) : open.delete(r.id); });
    return d;
  }

  function reschedulePanel(r) {
    const wrap = el('div', { class: 'sms' }, el('h4', { text: 'Reschedule' })), msg = el('p', { class: 'muted', role: 'status' });
    api('GET', '/api/admin/availability').then(({ json }) => {
      if (!json.ok || !json.settings.enabled) { wrap.append(el('p', { class: 'muted', text: 'The booking calendar is switched off (see Availability). Agree the new time with the patient and add a note.' })); return; }
      const doc = el('select', { 'aria-label': 'Doctor' }, Object.keys(json.settings.resources).map(id => el('option', { value: id, text: DOC[id], selected: id === r.request.targetDoctor })));
      const date = el('input', { type: 'date', 'aria-label': 'New date', min: todayEAT(), value: r.request.appointmentDate });
      const time = el('select', { 'aria-label': 'New time' });
      const load = async () => {
        time.replaceChildren(el('option', { value: '', text: 'Loading...' })); if (!date.value) return;
        const { json: j } = await api('GET', '/api/admin/availability?date=' + date.value);
        const sch = (j.schedule || []).find(s => s.resource === doc.value), free = (sch?.slots || []).filter(s => s.booked.length < sch.capacity);
        put(time, el('option', { value: '', text: free.length ? 'Choose a time' : 'No free times' }), free.map(s => el('option', { value: s.time, text: s.time })));
      };
      doc.addEventListener('change', load); date.addEventListener('change', load); load();
      wrap.append(el('div', { class: 'row' }, doc, date, time, el('button', { class: 'btn', type: 'button', text: 'Move appointment', onclick: async () => {
        if (!time.value) { msg.textContent = 'Choose a time first.'; return; }
        const { json: j } = await api('PATCH', '/api/admin/requests/' + r.id, { slot: { doctor: doc.value, date: date.value, time: time.value } });
        msg.textContent = j.ok ? 'Moved.' : (j.message || 'Could not move it.'); if (j.ok) loadRequests(); else load();
      } })), msg);
    });
    return wrap;
  }

  function smsPanel(r) {
    const wrap = el('div', { class: 'sms' }, el('h4', { text: 'Messages to the patient' })), msg = el('p', { class: 'muted', role: 'status' });
    const m = S.sms, canSend = m && m.mode !== 'off' && m.provider !== 'none';
    if (!r.patient.smsConsent) wrap.append(el('p', { class: 'muted', text: 'This patient did not agree to text messages. You can still copy a message below and send it by WhatsApp after phoning them.' }));
    (r.sms || []).forEach(s => {
      const ta = el('textarea', { rows: '3', maxlength: '480', 'aria-label': 'Message text', disabled: !['draft', 'failed'].includes(s.status) }); ta.value = s.text;
      const act = async (action, text) => { msg.textContent = '...'; const { json } = await api('POST', `/api/admin/requests/${r.id}/sms`, { action, smsId: s.id, text }); msg.textContent = json.ok ? 'Done.' : (json.message || json.error || 'Failed.'); loadRequests(); };
      wrap.append(el('div', { class: 'sms-item' },
        el('div', { class: 'sms-meta' }, el('strong', { text: EVENT[s.event] || s.event }), ' ', el('span', { class: 'badge s-' + s.status, text: s.status === 'dryrun' ? 'dry run' : s.status }), ` ${s.segments} message part(s), ${s.encoding}`),
        ta, s.error ? el('p', { class: 'err-list', text: s.error }) : null,
        ['draft', 'failed'].includes(s.status) ? el('div', { class: 'quick' },
          el('button', { class: 'btn', type: 'button', text: s.status === 'failed' ? 'Try again' : 'Approve and send', disabled: !canSend || !r.patient.smsConsent, title: canSend ? '' : 'No SMS provider is connected yet', onclick: () => act('send', ta.value) }),
          el('button', { class: 'btn ghost', type: 'button', text: 'Copy', onclick: () => copy(ta.value, msg) }),
          el('button', { class: 'btn danger', type: 'button', text: 'Discard', onclick: () => act('discard') })) : null));
    });
    const ev = el('select', { 'aria-label': 'Message type' }, Object.entries(EVENT).map(([k, l]) => el('option', { value: k, text: l })));
    wrap.append(el('div', { class: 'row' }, ev,
      el('button', { class: 'btn ghost', type: 'button', text: 'Copy this message', onclick: async () => { const { json } = await api('POST', `/api/admin/requests/${r.id}/sms`, { action: 'preview', event: ev.value }); if (json.ok) copy(json.text, msg); else msg.textContent = 'Could not prepare the text.'; } }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Prepare as draft', disabled: !m || m.mode === 'off' || !r.patient.smsConsent, onclick: async () => { const { json } = await api('POST', `/api/admin/requests/${r.id}/sms`, { action: 'prepare', event: ev.value }); msg.textContent = json.ok ? 'Draft prepared.' : (json.message || 'Could not prepare.'); loadRequests(); } })), msg);
    return wrap;
  }
  async function copy(text, out) { try { await navigator.clipboard.writeText(text); out.textContent = 'Copied. Paste it into WhatsApp or your phone.'; } catch { out.textContent = text; } }

  const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function exportCsv() {
    const head = ['Reference', 'Type', 'Status', 'Received (Addis Ababa)', 'Name', 'Phone', 'Email', 'Department / topic', 'Specialist', 'Date', 'Time', 'Reason / message', 'Notes'];
    const rows = S.items.map(r => r.type === 'appointment'
      ? [r.id, 'appointment', r.status, when(r.createdAt), r.patient.name, r.patient.phone, r.patient.email, DEPT[r.request.clinicalDepartment], DOC[r.request.targetDoctor], r.request.appointmentDate, r.request.slot ? r.request.slot.time : TIME[r.request.preferredTime], r.request.patientSymptoms, r.notes.map(n => n.text).join(' | ')]
      : [r.id, 'message', r.status, when(r.createdAt), r.sender.name, r.sender.phone, r.sender.email, TOPIC[r.message.inquiryType], '', '', '', r.message.message, r.notes.map(n => n.text).join(' | ')]);
    const csv = '\uFEFF' + [head, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: 'requests-' + todayEAT() + '.csv' });
    document.body.append(a); a.click(); a.remove();
  }

  /* ---------------------------------------------------- calendar */
  async function viewCalendar(v, date = todayEAT()) {
    const [{ json }, list] = await Promise.all([api('GET', '/api/admin/availability?date=' + date), api('GET', '/api/admin/requests?type=appointment')]);
    if (!json.ok) return v.replaceChildren(el('p', { class: 'msg err', text: 'Could not load the calendar.' }));
    const byId = Object.fromEntries((list.json.items || []).map(i => [i.id, i]));
    const nameOf = (id) => byId[id] ? `${byId[id].patient.name} (${byId[id].status})` : id;
    const parts = [el('h2', { class: 'vt', text: 'Calendar' }), el('div', { class: 'cal-head' },
      el('button', { class: 'btn ghost', type: 'button', text: '‹ Previous day', onclick: () => viewCalendar(v, addDays(date, -1)) }),
      el('input', { type: 'date', value: date, 'aria-label': 'Day', onchange: (e) => e.target.value && viewCalendar(v, e.target.value) }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Next day ›', onclick: () => viewCalendar(v, addDays(date, 1)) }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Today', onclick: () => viewCalendar(v) }))];
    if (!json.settings.enabled) parts.push(el('div', { class: 'banner', text: 'The booking calendar is switched off, so patients choose "morning" or "afternoon" and staff arrange the exact time. Turn it on under Availability once the clinic schedule is entered.' }));
    else (json.schedule || []).forEach(sc => {
      const body = sc.closed ? el('p', { class: 'muted', text: 'Closed on this date.' }) : !sc.slots.length ? el('p', { class: 'muted', text: 'No working hours on this day.' })
        : el('div', { class: 'slots' }, sc.slots.map(s => el('div', { class: 'slot ' + (s.booked.length >= sc.capacity ? 'full' : 'free') }, el('b', { text: s.time }), s.booked.length ? s.booked.map(id => el('span', { text: nameOf(id), style: 'display:block' })) : el('span', { class: 'muted', text: 'Free' }))));
      parts.push(el('div', { class: 'card res-card' }, el('h3', { text: DOC[sc.resource] + (sc.capacity > 1 ? ` (${sc.capacity} at a time)` : '') }), body));
    });
    const loose = (list.json.items || []).filter(i => i.request.appointmentDate === date && !i.request.slot && i.status !== 'cancelled');
    if (loose.length) parts.push(el('div', { class: 'card res-card' }, el('h3', { text: 'Requests for this day without a fixed time' }),
      el('ul', { class: 'log' }, loose.map(i => el('li', { text: `${i.patient.name}: ${TIME[i.request.preferredTime] || ''}, ${DEPT[i.request.clinicalDepartment]} (${i.status}, ${i.id})` })))));
    v.replaceChildren(...parts);
  }

  /* ---------------------------------------------------- availability (administrators edit) */
  async function viewAvailability(v) {
    const { json } = await api('GET', '/api/admin/availability'); if (!json.ok) return v.replaceChildren(el('p', { class: 'msg err', text: 'Could not load.' }));
    const s = json.settings, ro = !isAdmin(), closed = [...s.closedDates];
    const enabled = el('input', { type: 'checkbox', id: 'av-en', checked: s.enabled, disabled: ro });
    const slotMin = el('select', { id: 'av-sm', disabled: ro }, [10, 15, 20, 30, 45, 60, 90].map(n => el('option', { value: n, text: n + ' minutes', selected: n === s.slotMinutes })));
    const maxDays = el('input', { type: 'number', id: 'av-md', min: '1', max: '180', value: s.maxDaysAhead, disabled: ro });
    const lead = el('input', { type: 'number', id: 'av-ml', min: '0', max: '72', value: s.minLeadHours, disabled: ro });
    const chips = el('div', { class: 'chips' });
    const renderChips = () => chips.replaceChildren(...closed.sort().map(d => el('span', { class: 'chip' }, d, ro ? null : el('button', { type: 'button', 'aria-label': 'Remove ' + d, text: '×', onclick: () => { closed.splice(closed.indexOf(d), 1); renderChips(); } }))));
    renderChips();
    const addDate = el('input', { type: 'date', 'aria-label': 'Closed date', disabled: ro });
    const docs = Object.keys(s.resources).map(id => {
      const r = s.resources[id];
      const dep = Object.keys(DEPT).map(k => el('label', {}, el('input', { type: 'checkbox', value: k, checked: r.departments.includes(k), disabled: ro }), DEPT[k]));
      const capIn = el('input', { type: 'number', min: '1', max: '10', value: r.capacity, disabled: ro, 'aria-label': DOC[id] + ' people at once', style: 'width:80px' });
      const rows = DAYS.map(d => {
        const rg = r.weekly[d] || [], inp = (val, l) => el('input', { type: 'time', value: val || '', 'aria-label': `${DOC[id]} ${d} ${l}`, disabled: ro });
        const a = [inp(rg[0]?.[0], 'start'), inp(rg[0]?.[1], 'end'), inp(rg[1]?.[0], 'second start'), inp(rg[1]?.[1], 'second end')];
        return { d, a, node: el('div', { class: 'avail-day' }, el('span', { class: 'dn', text: d }), a) };
      });
      return { id, dep, capIn, rows, node: el('div', { class: 'card res-card' }, el('h3', { text: DOC[id] }), el('div', { class: 'checks' }, dep), el('label', { text: 'People seen at the same time' }), capIn,
        el('p', { class: 'muted', text: 'Working hours (empty = day off; use the second range for the afternoon after a break)' }), rows.map(x => x.node)) };
    });
    const out = el('div', { role: 'status' });
    const save = el('button', { class: 'btn primary', type: 'button', text: 'Save schedule', style: 'width:auto;padding:12px 24px', onclick: async () => {
      const body = { enabled: enabled.checked, slotMinutes: Number(slotMin.value), maxDaysAhead: Number(maxDays.value), minLeadHours: Number(lead.value), closedDates: closed, resources: {} };
      docs.forEach(x => {
        body.resources[x.id] = { departments: x.dep.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value), capacity: Number(x.capIn.value), weekly: {} };
        x.rows.forEach(r => { const rg = []; if (r.a[0].value && r.a[1].value) rg.push([r.a[0].value, r.a[1].value]); if (r.a[2].value && r.a[3].value) rg.push([r.a[2].value, r.a[3].value]); if (rg.length) body.resources[x.id].weekly[r.d] = rg; });
      });
      const { json: j } = await api('PUT', '/api/admin/availability', body);
      out.replaceChildren(j.ok ? el('p', { class: 'banner ok', text: 'Saved. ' + (j.settings.enabled ? 'Patients now choose real time slots.' : 'The calendar is still switched off, so patients use morning / afternoon.') })
        : el('div', { class: 'msg err' }, 'Please fix:', el('ul', { class: 'err-list' }, Object.entries(j.errors || { _: 'Could not save.' }).map(([k, m]) => el('li', { text: `${DOC[k] || k}: ${m}` })))));
    } });
    put(v, el('h2', { class: 'vt', text: 'Availability' }),
      el('div', { class: 'banner', text: ro ? 'Only administrators can change the schedule.' : "The booking calendar stays OFF until you switch it on here. Enter each doctor's real working hours first (check them against the clinic's own calendar). While it is off, patients just choose morning or afternoon." }),
      el('div', { class: 'card res-card' }, el('label', { class: 'checks' }, enabled, 'Switch the booking calendar on (patients pick real time slots)'),
        el('div', { class: 'row' }, el('div', {}, el('label', { for: 'av-sm', text: 'Appointment length' }), slotMin), el('div', {}, el('label', { for: 'av-md', text: 'Days ahead patients can book' }), maxDays), el('div', {}, el('label', { for: 'av-ml', text: 'Hours of notice needed (for today)' }), lead)),
        el('h3', { text: 'Days the clinic is closed (holidays)' }), chips,
        ro ? null : el('div', { class: 'row' }, addDate, el('button', { class: 'btn ghost', type: 'button', text: 'Add closed date', onclick: () => { if (addDate.value && !closed.includes(addDate.value)) { closed.push(addDate.value); renderChips(); } addDate.value = ''; } }))),
      docs.map(x => x.node), ro ? null : save, out, s.updatedAt ? el('p', { class: 'muted', text: `Last saved ${when(s.updatedAt)} by ${s.updatedBy}.` }) : null);
  }

  /* ---------------------------------------------------- team */
  async function viewTeam(v, reveal) {
    const { json } = await api('GET', '/api/admin/users'); if (!json.ok) return v.replaceChildren(el('p', { class: 'msg err', text: 'Could not load the team.' }));
    const out = el('p', { class: 'muted', role: 'status' });
    const shown = el('div', { id: 'tempBox' });
    if (reveal) shown.append(el('div', { class: 'card' }, el('h3', { text: reveal.title }), el('p', { text: `Give this temporary password to ${reveal.who} in person or by phone. It is shown only once. They must choose their own password at the first login.` }), el('div', { class: 'temp', id: 'tempPw', text: reveal.pw }), el('div', {}, el('button', { class: 'btn ghost', type: 'button', text: 'Copy', onclick: () => copy(reveal.pw, out) }))));
    const un = el('input', { id: 'nu-un', type: 'text', placeholder: 'for example meron', autocapitalize: 'none', maxlength: '30' }), nm = el('input', { id: 'nu-nm', type: 'text', placeholder: 'Full name', maxlength: '60' });
    const role = el('select', { id: 'nu-r' }, el('option', { value: 'staff', text: 'Staff (requests, calendar, messages)' }), el('option', { value: 'admin', text: 'Administrator (everything, including team and schedule)' }));
    const create = el('button', { class: 'btn', type: 'button', id: 'nu-go', text: 'Create account', onclick: async () => {
      const { json: j } = await api('POST', '/api/admin/users', { username: un.value, name: nm.value, role: role.value });
      if (!j.ok) { out.textContent = j.message || 'Could not create.'; return; }
      viewTeam(v, { title: 'Account created: ' + j.user.username, who: j.user.name, pw: j.tempPassword });
    } });
    const patch = async (u, body, title) => { const { json: j } = await api('PATCH', '/api/admin/users/' + u.username, body); if (!j.ok) { out.textContent = j.message || 'Failed.'; return; } viewTeam(v, j.tempPassword ? { title, who: u.name, pw: j.tempPassword } : undefined); };
    const rows = json.users.map(u => el('tr', { 'data-user': u.username }, el('td', {}, el('strong', { text: u.name }), el('br'), el('span', { class: 'muted', text: u.username + (u.isOwner ? ' (owner, managed in Netlify)' : '') })),
      el('td', { text: u.role }), el('td', {}, el('span', { class: 'badge ' + (u.active ? 's-confirmed' : 's-cancelled'), text: u.active ? 'active' : 'disabled' }), u.mustChangePassword ? el('span', { class: 'pill', text: 'must change password' }) : null),
      el('td', { class: 'muted', text: u.lastLoginAt ? when(u.lastLoginAt) : 'never' }),
      el('td', {}, u.isOwner ? null : el('div', { class: 'quick' },
        el('button', { class: 'btn ghost', type: 'button', text: u.active ? 'Disable' : 'Enable', onclick: () => patch(u, { active: !u.active }) }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Reset password', onclick: () => { if (confirm('Reset the password for ' + u.name + '? They will be signed out everywhere.')) patch(u, { resetPassword: true }, 'New temporary password for ' + u.username); } }),
        el('button', { class: 'btn ghost', type: 'button', text: u.role === 'admin' ? 'Make staff' : 'Make administrator', onclick: () => patch(u, { role: u.role === 'admin' ? 'staff' : 'admin' }) })))));
    v.replaceChildren(el('h2', { class: 'vt', text: 'Team' }),
      el('div', { class: 'banner', text: 'Give every person their own account. When someone leaves, press Disable: they are signed out immediately. The "owner" login is controlled by ADMIN_PASSWORD in the Netlify settings (change that value and redeploy to rotate it).' }),
      shown, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Person', 'Role', 'Status', 'Last login', ''].map(h => el('th', { text: h })))), el('tbody', {}, rows)),
      el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', { text: 'Add a person' }), el('div', { class: 'row' }, el('div', {}, el('label', { for: 'nu-un', text: 'Username' }), un), el('div', {}, el('label', { for: 'nu-nm', text: 'Full name' }), nm), el('div', {}, el('label', { for: 'nu-r', text: 'Role' }), role), create), out));
  }

  /* ---------------------------------------------------- activity + account */
  async function viewActivity(v) {
    const { json } = await api('GET', '/api/admin/audit'); if (!json.ok) return v.replaceChildren(el('p', { class: 'msg err', text: 'Could not load.' }));
    v.replaceChildren(el('h2', { class: 'vt', text: 'Activity log' }), el('p', { class: 'muted', text: 'Who did what, newest first (last 200 actions).' }),
      el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['When', 'Who', 'Action', 'About'].map(h => el('th', { text: h })))),
        el('tbody', {}, json.entries.map(e => el('tr', {}, el('td', { text: when(e.at) }), el('td', { text: e.actor }), el('td', { text: e.action.replace(/_/g, ' ') }), el('td', { text: e.target || '' }))))));
  }
  function viewAccount(v) {
    const msg = el('p', { class: 'msg err', hidden: true, role: 'alert' }), ok = el('p', { class: 'banner ok', hidden: true, text: 'Password changed. Your other devices were signed out.' });
    const cur = el('input', { id: 'ac-cur', type: 'password', autocomplete: 'current-password' }), nw = el('input', { id: 'ac-new', type: 'password', autocomplete: 'new-password', minlength: '10' });
    v.replaceChildren(el('h2', { class: 'vt', text: 'My account' }), el('div', { class: 'card' }, el('p', {}, el('strong', { text: S.me.name }), ` (${S.me.username}, ${S.me.role})`),
      S.me.isOwner ? el('p', { class: 'muted', text: 'The owner password is set by ADMIN_PASSWORD in the Netlify settings. To rotate it, change that value and redeploy: every owner session is then signed out.' })
        : el('form', { id: 'pwForm', onsubmit: async (e) => {
            e.preventDefault(); msg.hidden = true; ok.hidden = true;
            const { json } = await api('POST', '/api/admin/password', { current: cur.value, next: nw.value });
            if (json.ok) { cur.value = nw.value = ''; ok.hidden = false; } else { msg.textContent = json.message || (json.error === 'wrong_current' ? 'The current password is wrong.' : 'Could not change the password.'); msg.hidden = false; }
          } }, el('label', { for: 'ac-cur', text: 'Current password' }), cur, el('label', { for: 'ac-new', text: 'New password (at least 10 characters)' }), nw, msg, ok, el('button', { class: 'btn primary', type: 'submit', text: 'Change password', style: 'width:auto' }))));
  }

  /* ---------------------------------------------------- start */
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('loginMsg'); m.hidden = true;
    const { status, json } = await api('POST', '/api/admin/session', { username: $('un').value, password: $('pw').value });
    if (status === 200) { $('pw').value = ''; return enter(json.user); }
    m.textContent = status === 429 ? 'Too many wrong attempts. Wait 15 minutes and try again.' : status === 503 ? NOT_SET : 'Wrong username or password.'; m.hidden = false;
  });
  $('mustForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('mcMsg'); m.hidden = true;
    const { status, json } = await api('POST', '/api/admin/password', { current: $('mc-cur').value, next: $('mc-new').value });
    if (status === 200) { $('mc-cur').value = $('mc-new').value = ''; return enter(json.user); }
    m.textContent = json.message || (json.error === 'wrong_current' ? 'The temporary password is wrong.' : 'Could not save the password.'); m.hidden = false;
  });
  $('logoutBtn').addEventListener('click', async () => { await api('DELETE', '/api/admin/session'); signedOut(); });
  (async function init() {
    const { status, json } = await api('GET', '/api/admin/session');
    if (status === 200) enter(json.user); else if (status === 503) fatal(NOT_SET); else showOnly('loginCard');
  })();
})();
