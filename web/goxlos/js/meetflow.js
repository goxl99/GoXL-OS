/* Meeting flow: plan a meeting (Calendar, Meetings, client page), client meeting requests, confirm / decline /
 * reschedule / cancel, and "Mark completed" which creates the session (where both sides add decisions and a review).
 * A meeting is client_items kind 'meeting' of ONE client, so every form here works on one client at a time and the
 * portal only ever shows the signed-in client's own meetings. Loaded after app.js. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var SESS_TYPE = { 'Weekly review': 'Review', 'Founder session': 'Check-in', 'Strategy meeting': 'Strategy', 'Discovery meeting': 'Workshop', 'Operations meeting': 'Review' };
  var CLIENT_SEES = ['Requested', 'Scheduled', 'Approved', 'Declined', 'Cancelled'];
  var isClientLogin = function () { return !!(window.GX_ME && GX_ME.isClient); };
  var dayOf = function (c, iso) { return diff(D0(iso), D0(c.start)) + 1; };
  var addMin = function (t, m) { var p = String(t || '10:00').split(':'), n = (+p[0] * 60 + +p[1] + m) % 1440; return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };
  var mid = function () { return 'M-' + Date.now().toString(36).slice(-5).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(); };
  var dateOf = function (c, m) { return m.date || (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(dayDate(c, m.day)); };
  var inject = function (h, btn) { return h.replace('</div></div>', '</div>' + btn + '</div>'); };
  // Owner = the GoXL person responsible for the meeting (stored as m.by, shown in the Meetings list).
  var ownerSel = function (id, cur) {
    var ps = (window.GXTeamTasks ? GXTeamTasks.people() : []).slice();
    if (cur && ps.indexOf(cur) < 0) ps.unshift(cur);
    return '<label class="f">Meeting owner<select id="' + id + '">' + ps.map(function (p) { return '<option ' + (p === cur ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></label>';
  };
  var gm = function (v) { var a = v.split('|'), c = C(a[0]); return [c, c && c.meetings.find(function (x) { return x.id === a[1]; })]; };


  // ---- tell the client (email + WhatsApp, through the normal Communication rules) when GoXL sets, moves or cancels a meeting ----
  RULES.push(['meeting_set', 'You schedule, move or cancel a meeting', 'client', 'auto', 'Tells the client the date, time, mode and owner of the meeting']);
  function tell(c, m, what) {
    try {
      if (isClientLogin() || !c || !m) return;
      if (!DB.auto.meeting_set) DB.auto.meeting_set = { on: true, mode: 'auto', wa: true };
      var d = dateOf(c, m), when = new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + (m.time ? ' at ' + m.time : '');
      var first = String(c.founder || c.name).replace(/^Mr\.\s*|^Ms\.\s*/, '').split(' ')[0];
      var det = [m.mode ? 'Mode: ' + m.mode : '', m.by ? 'With: ' + m.by : '', m.agenda ? 'Agenda / link: ' + m.agenda : ''].filter(Boolean);
      var subject = 'Meeting ' + what + ': ' + m.title + ', ' + when;
      var body = 'Hello ' + first + ',\n\nYour meeting is ' + what + '.\n\n' + m.title + '\nWhen: ' + when + '\n' + det.join('\n') +
        '\n\nYou can see it in your GoXL portal. If this time does not work, reply to this message and we will find another.\n\nWarm regards,\nViraj Desai\nGoXL Consulting Solutions, Clarity Before Action';
      var wa = 'Hello ' + first + ', your meeting "' + m.title + '" with GoXL is ' + what + ': ' + when + (m.mode ? ' (' + m.mode + ')' : '') + (m.by ? ' with ' + m.by : '') + '. If this time does not work, just reply here. – GoXL';
      fire('meeting_set', c, { subject: subject, body: body, wa: wa });
      autoWa(c, m, what, first, when);
    } catch (e) { }
  }

  // Send the WhatsApp notice straight away with the approved template meeting_reminder_v1 (WhatsApp only lets a business
  // start a chat with an approved template). Skipped for cancellations, when not live, or when the client has no WhatsApp number.
  async function autoWa(c, m, what, first, when) {
    try {
      if (what === 'cancelled' || !DB.live || !window.GXWA || !GXWA.call) return;
      var k = ct(c), cfg = rule('meeting_set'); if (!cfg.on || !cfg.wa || !k.wa || digits(k.phone).length < 10) return;
      var row = DB.outbox.find(function (x) { return x.ev === 'meeting_set' && x.ch === 'WhatsApp' && x.cid === c.id && x.status === 'Ready in WhatsApp'; }); if (!row) return;
      var clean = function (s) { return String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim(); };
      var d = dateOf(c, m), day = new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
      row.status = 'Sending…';
      await GXWA.call('send', { to: digits(k.phone), template: 'meeting_reminder_v1', lang: 'en', params: [clean(first), clean(m.title), day, clean(m.time || 'the planned time')] });
      row.status = 'Sent'; row.sent = nowStamp(); row.err = '';
    } catch (e) {
      var r = DB.outbox.find(function (x) { return x.ev === 'meeting_set' && x.ch === 'WhatsApp' && x.cid === c.id && x.status === 'Sending…'; });
      if (r) { r.status = 'Ready in WhatsApp'; r.err = (e && e.message) || 'Could not send'; }
    }
    save(); render();
  }

  // ---- plan a meeting ----
  ACT.planMeet = function (v) {
    var a = String(v || '').split('|'), cid = a[0] || '', date = a[1] || TODAY_ISO, locked = !!cid && !!C(cid);
    var cl = locked ? [C(cid)] : DB.clients;
    if (!cl.length) { toast('Add a client first'); return; }
    modal('<h2>Plan a meeting</h2><div class="grid g2"><label class="f">Client<select id="pm-c"' + (locked ? ' disabled' : '') + '>' + cl.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Meeting type<select id="pm-k">' + MTYPES.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="f">Title<input id="pm-t" placeholder="e.g. Weekly review"></label>' +
      '<div class="grid g3"><label class="f">Date<input id="pm-d" type="date" value="' + esc(date) + '"></label><label class="f">Time<input id="pm-h" type="time" value="11:00"></label>' +
      '<label class="f">Mode<select id="pm-m">' + SES_M.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></label></div>' +
      ownerSel('pm-o', (locked && C(cid).pm) || ME_NAME()) +
      '<label class="f">Agenda or link (optional)<textarea id="pm-a" style="min-height:60px" placeholder="What we will cover, or the meeting link"></textarea></label>' +
      '<p class="muted sm">The client sees this meeting in their portal as soon as it is saved.</p>' +
      '<div class="row"><button class="btn pri" data-a="planSave">Save meeting</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.planSave = function () {
    var c = C(el('pm-c').value), t = el('pm-t').value.trim(), d = el('pm-d').value;
    if (!c) { toast('Choose the client'); return; }
    if (!t) t = el('pm-k').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { toast('Choose the date'); return; }
    var m = { id: mid(), title: t, type: el('pm-k').value, day: dayOf(c, d), date: d, time: el('pm-h').value || '11:00', mode: el('pm-m').value, agenda: el('pm-a').value.trim(), status: 'Scheduled', by: (el('pm-o') && el('pm-o').value) || c.pm || ME_NAME(), minutes: null, from: 'goxl' };
    c.meetings.push(m); logA(c, 'Meeting planned: ' + t + ' on ' + d + '.'); save(); tell(c, m, 'scheduled'); closeM(); render(); toast('Meeting planned for ' + c.name);
  };

  // ---- requests from the client ----
  ACT.reqMeet = function (cid) {
    var c = C(cid); if (!c) return;
    if (isClientLogin() && GX_ME.clientId && GX_ME.clientId !== cid) return;
    modal('<h2>Request a meeting</h2><label class="f">What is it about?<input id="rq1" placeholder="e.g. Review the pricing plan"></label><label class="f">Preferred day and time<input id="rq2" placeholder="e.g. Tuesday afternoon"></label><div class="row"><button class="btn pri" data-a="sendReq" data-v="' + cid + '">Send request</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.sendReq = function (cid) {
    var c = C(cid), t = el('rq1').value.trim(); if (!t) { toast('Add a topic'); return; }
    if (isClientLogin() && GX_ME.clientId && GX_ME.clientId !== cid) return;
    c.meetings.push({ id: mid(), title: t, type: 'Founder session', day: curDay(c), time: '', status: 'Requested', from: 'client', pref: el('rq2').value.trim() || 'Any time', by: c.founder || 'Client', asked: TODAY_ISO, minutes: null });
    logA(c, 'Client requested a meeting: ' + t); save(); closeM(); render(); toast('Request sent to GoXL. You will see it confirmed here.');
  };
  var reqs = function (c) { return c.meetings.filter(function (m) { return m.status === 'Requested'; }); };
  ACT.reqConfirm = function (v) {
    var g = gm(v), c = g[0], m = g[1]; if (!m) return;
    modal('<h2>Meeting request</h2><p class="muted sm">' + esc(c.name) + ' · asked ' + esc(m.asked || '') + '</p><p><b>' + esc(m.title) + '</b><br><span class="faint sm">Preferred: ' + esc(m.pref || 'any time') + '</span></p>' +
      '<div class="grid g3"><label class="f">Date<input id="rc-d" type="date" value="' + addISO(TODAY_ISO, 2) + '"></label><label class="f">Time<input id="rc-h" type="time" value="11:00"></label><label class="f">Mode<select id="rc-m">' + SES_M.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></label></div>' +
      ownerSel('rc-o', c.pm || ME_NAME()) + '<label class="f">Note to the client (optional)<input id="rc-n"></label><div class="row"><button class="btn pri" data-a="reqOk" data-v="' + v + '">Confirm meeting</button><button class="btn" style="color:var(--red)" data-a="reqNo" data-v="' + v + '">Decline</button><button class="btn" data-a="closeM">Close</button></div>');
  };
  ACT.reqOk = function (v) {
    var g = gm(v), c = g[0], m = g[1], d = el('rc-d').value; if (!m) return; if (!d) { toast('Choose the date'); return; }
    Object.assign(m, { status: 'Scheduled', date: d, day: dayOf(c, d), time: el('rc-h').value || '11:00', mode: el('rc-m').value, note: el('rc-n').value.trim(), by: (el('rc-o') && el('rc-o').value) || c.pm || ME_NAME() });
    logA(c, 'Meeting request confirmed for ' + d + ': ' + m.title); save(); tell(c, m, 'confirmed'); closeM(); render(); toast('Confirmed. The client sees it in their portal.');
  };
  ACT.reqNo = function (v) {
    var g = gm(v), c = g[0], m = g[1]; if (!m) return; var n = el('rc-n') ? el('rc-n').value.trim() : '';
    m.status = 'Declined'; m.note = n; logA(c, 'Meeting request declined: ' + m.title); save(); closeM(); render(); toast('Request declined');
  };

  // ---- open a meeting: requests get the confirm form, scheduled ones get the actions ----
  var _om = ACT.openMeeting;
  ACT.openMeeting = function (v) {
    var g = gm(v), m = g[1];
    if (m && m.status === 'Requested' && !isClientLogin()) { ACT.reqConfirm(v); return; }
    _om(v);
    if (m && m.status === 'Scheduled' && !isClientLogin()) {
      var p = document.querySelector('#md p.muted'), when = dateOf(g[0], m);
      if (p) p.insertAdjacentHTML('afterend', '<div class="row" style="margin:8px 0 12px;flex-wrap:wrap"><button class="btn pri" data-a="mDone" data-v="' + v + '">Mark completed</button><button class="btn" data-a="mMove" data-v="' + v + '">Reschedule</button><button class="btn" style="color:var(--red)" data-a="mCancel" data-v="' + v + '">Cancel meeting</button></div>' +
        (m.agenda ? '<p class="sm"><b>Agenda:</b> ' + esc(m.agenda) + '</p>' : '') + '<p class="faint sm">' + esc(when) + ' ' + esc(m.time || '') + (m.mode ? ' · ' + esc(m.mode) : '') + '</p>');
    }
  };
  ACT.mMove = function (v) {
    var g = gm(v), c = g[0], m = g[1]; if (!m) return;
    modal('<h2>Reschedule</h2><p class="muted sm">' + esc(m.title) + ' · ' + esc(c.name) + '</p><div class="grid g2"><label class="f">Date<input id="mv-d" type="date" value="' + esc(dateOf(c, m)) + '"></label><label class="f">Time<input id="mv-h" type="time" value="' + esc(m.time || '11:00') + '"></label></div><div class="row"><button class="btn pri" data-a="mMoveOk" data-v="' + v + '">Save</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.mMoveOk = function (v) {
    var g = gm(v), c = g[0], m = g[1], d = el('mv-d').value; if (!m || !d) { toast('Choose the date'); return; }
    m.date = d; m.day = dayOf(c, d); m.time = el('mv-h').value || m.time; logA(c, 'Meeting moved to ' + d + ': ' + m.title); save(); tell(c, m, 'rescheduled'); closeM(); render(); toast('Meeting rescheduled');
  };
  ACT.mCancel = function (v) {
    var g = gm(v), c = g[0], m = g[1]; if (!m) return;
    m.status = 'Cancelled'; logA(c, 'Meeting cancelled: ' + m.title); save(); tell(c, m, 'cancelled'); closeM(); render(); toast('Meeting cancelled');
  };

  // ---- mark completed: creates the session ----
  ACT.mDone = function (v) {
    var g = gm(v), c = g[0], m = g[1]; if (!m) return;
    c.sessions = c.sessions || [];
    var ex = m.sn && c.sessions.filter(function (s) { return s.n === m.sn; })[0];
    if (!ex) {
      var n = c.sessions.reduce(function (a, x) { return Math.max(a, x.n); }, 0) + 1, st = m.time || '11:00';
      ex = { n: n, date: dateOf(c, m), topic: m.title, desc: m.agenda || '', type: SESS_TYPE[m.type] || 'Other', mode: m.mode || 'Online', start: st, end: addMin(st, 60), topics: '', decisions: [], status: 'Completed', cAct: '', gAct: '', fb: null, notes: '', cons: '', rev: null, mid: m.id };
      c.sessions.push(ex); m.sn = n; logA(c, 'Session ' + n + ' created from meeting: ' + m.title);
    }
    m.status = 'Awaiting transcript'; save(); closeM(); render(); toast('Session ' + ex.n + ' created. Add the key decisions and your review.'); ACT.sesOpen(c.id + '|' + ex.n);
  };

  // ---- pages ----
  var reqCard = function (L) {
    return L.length ? '<div class="card" style="margin-bottom:14px;border-color:#F5DDA1;background:#FFFBEB"><h3>Meeting requests (' + L.length + ')</h3>' + L.map(function (r) {
      return '<div class="tk"><span class="ic">?</span><div style="flex:1"><b>' + esc(r.m.title) + '</b><div class="faint sm">' + esc(r.c.name) + ' · wants: ' + esc(r.m.pref || 'any time') + '</div></div><button class="btn sm acc" data-a="reqConfirm" data-v="' + r.c.id + '|' + r.m.id + '">Review</button></div>';
    }).join('') + '</div>' : '';
  };
  var allReqs = function () { return DB.clients.flatMap(function (c) { return reqs(c).map(function (m) { return { c: c, m: m }; }); }); };
  var _pm = PG.meetings;
  PG.meetings = function () {
    var h = inject(_pm(), '<button class="btn pri" data-a="planMeet">Plan a meeting</button>'), r = reqCard(allReqs());
    return r ? h.replace('<div class="card tw">', r + '<div class="card tw">') : h;
  };
  var _wm = WT.meetings;
  WT.meetings = function (c) {
    var r = reqCard(reqs(c).map(function (m) { return { c: c, m: m }; }));
    return r + _wm(c).replace('<button class="btn pri" data-a="startSession">Start session</button>', '<button class="btn pri" data-a="planMeet" data-v="' + c.id + '">Plan a meeting</button> <button class="btn" data-a="startSession">Start session</button>');
  };
  var _cal = PG.calendar;
  PG.calendar = function () {
    var h = inject(_cal(), '<button class="btn pri" data-a="planMeet">Plan a meeting</button>'), n = allReqs().length;
    var i = h.indexOf('</div></div>') + 12;
    return n && i > 11 ? h.slice(0, i) + '<div class="card" style="margin-bottom:14px;border-color:#F5DDA1;background:#FFFBEB"><b>' + n + ' meeting request' + (n === 1 ? '' : 's') + ' waiting.</b> <button class="btn sm acc" data-a="nav" data-v="meetings">Review</button></div>' + h.slice(i) : h;
  };

  // client portal: only this client's meetings, with the request status visible
  pMeet = function (c) {
    var L = c.meetings.filter(function (m) { return CLIENT_SEES.indexOf(m.status) >= 0; }).sort(function (a, b) { return (b.day || 0) - (a.day || 0); });
    return '<div class="card"><div class="row" style="margin-bottom:8px"><b>Your meetings</b><span class="sp"></span><button class="btn sm acc" data-a="reqMeet" data-v="' + c.id + '">Request a meeting</button></div>' + (L.map(function (m) {
      var st = m.status === 'Requested' ? 'Waiting for GoXL to confirm' : m.status, when = m.status === 'Requested' ? 'Preferred: ' + esc(m.pref || 'any time') : fdy(dayDate(c, m.day)) + ' ' + esc(m.time || '') + (m.mode ? ' · ' + esc(m.mode) : '');
      var mins = m.status === 'Approved' && m.minutes ? ['summary', 'decisions', 'actions', 'questions'].map(function (k) {
        return m.minutes[k] && m.minutes[k].length ? '<div class="sm" style="margin-top:6px"><b>' + { summary: 'Summary', decisions: 'Decisions', actions: 'Agreed actions', questions: 'Open questions' }[k] + '</b><ul style="margin:2px 0">' + m.minutes[k].map(function (x) { return '<li>' + esc(typeof x === 'string' ? x : x.title) + '</li>'; }).join('') + '</ul></div>' : '';
      }).join('') : '';
      return '<div class="tk"><span class="ic">M</span><div style="flex:1"><b>' + esc(m.title) + '</b><div class="faint sm">' + when + ' · ' + esc(st) + '</div>' + (m.agenda ? '<div class="sm">' + esc(m.agenda) + '</div>' : '') + (m.note ? '<div class="sm">Note from GoXL: ' + esc(m.note) + '</div>' : '') + mins + '</div></div>';
    }).join('') || '<div class="empty">No meetings yet. Use Request a meeting to ask for one.</div>') + '</div>';
  };
  // the "Start a session" form: pre-select the client you are on
  var _ss = ACT.startSession;
  ACT.startSession = function () { _ss(); var s = el('sc'); if (s && S.cid && S.page === 'clients' && [].some.call(s.options, function (o) { return o.value === S.cid; })) s.value = S.cid; };
})();
