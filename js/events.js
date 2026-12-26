/* Calendar bookings tagged GoXL Tech or Consulting. Staff see them inside the existing Calendar page (with a tag
 * filter); Tech Members get their own calendar showing only Tech events and their task dates, plus an Overview.
 * The database decides who can read or book which tag. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var sb = function () { return window.GXStore && GXStore.sb; };
  var role = function () { return (window.GX_ME && GX_ME.role) || ''; };
  var techMember = function () { return role() === 'Tech Member'; };
  var lead = function () { return ['Super Admin', 'Founder / Director', 'Project Manager'].indexOf(role()) >= 0; };
  var TAG = { tech: 'Tech', company: 'Consulting' };
  var founder = function () { return ['Super Admin', 'Founder / Director'].indexOf(role()) >= 0; };
  var STATE = { requested: 'Requested', accepted: 'Accepted', declined: 'Declined' };
  var title = function (b) { return (b.time ? b.time + ' ' : '') + b.title + (STATE[b.status] ? ' (' + STATE[b.status] + ')' : ''); };
  var spaces = function () { return techMember() ? ['tech'] : lead() ? ['company', 'tech'] : ['company']; };
  var list = [], loadedAt = 0;
  var dk = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  async function load() {
    loadedAt = Date.now();
    var r = await sb().from('calendar_bookings').select('*').order('date', { ascending: true }).limit(1000);
    if (r.error) throw r.error;
    list = (r.data || []).slice().sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
  }
  // read again when the page is opened and the copy is older than half a minute
  function fresh() {
    if (!sb() || Date.now() - loadedAt < 30000) return;
    load().then(function () { render(); }).catch(function (e) { toast(e.message || 'Could not load events'); });
  }
  var label = function (b) { return TAG[b.space] + ' · ' + title(b); };

  /* ---------- booking and details ---------- */
  ACT.evNew = function (date) {
    var opts = spaces().map(function (s) { return '<option value="' + s + '">' + TAG[s] + '</option>'; }).join('');
    modal('<h2>Book an event or date</h2><label class="f">Title<input id="ev-t" maxlength="200"></label><div class="grid g2"><label class="f">Date<input type="date" id="ev-d" value="' + esc(date || S.cday || dk(new Date())) + '"></label><label class="f">Time (optional)<input type="time" id="ev-h"></label>' +
      '<label class="f">Type<select id="ev-y"><option>Event</option><option>Meeting</option><option>Deadline</option><option>Important date</option></select></label><label class="f">Tag<select id="ev-s">' + opts + '</select></label></div><label class="f">Notes<textarea id="ev-n" maxlength="1000"></textarea></label>' +
      (founder() ? '' : '<label class="row sm" style="justify-content:flex-start;gap:8px;margin:6px 0"><input type="checkbox" id="ev-v" style="width:auto"> Meeting with Viraj (he accepts or declines it)</label>') +
      '<div class="row"><button class="btn pri" data-a="evSave">Book</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.evSave = async function () {
    var row = { title: el('ev-t').value.trim(), date: el('ev-d').value, time: el('ev-h').value, type: el('ev-y').value, space: el('ev-s').value, notes: el('ev-n').value.trim(), with_founder: !!(el('ev-v') && el('ev-v').checked) };
    if (row.with_founder && row.type === 'Event') row.type = 'Meeting';
    if (!row.title || !row.date) { toast('Enter a title and a date'); return; }
    var r = await sb().from('calendar_bookings').insert(row);
    if (r.error) { toast(r.error.message); return; }
    closeM(); toast(row.with_founder ? 'Request sent to Viraj' : 'Booked'); await load(); S.cday = row.date; render();
  };
  ACT.evOpen = function (id) {
    var b = list.filter(function (x) { return String(x.id) === String(id); })[0]; if (!b) return;
    var canDelete = founder() || (lead() && !b.with_founder) || (window.GX_ME && b.by_id === GX_ME.id);
    modal('<h2>' + esc(b.title) + '</h2><p class="sm">' + esc(TAG[b.space]) + ' · ' + esc(b.type) + '<br>' + esc(fdy(D0(b.date))) + (b.time ? ' · ' + esc(b.time) : '') + '<br>Booked by ' + esc(b.by_name || '') + (b.with_founder ? '<br>Meeting with Viraj' + (STATE[b.status] ? ' · ' + STATE[b.status] : '') : '') + '</p>' + (b.notes ? '<p class="sm">' + esc(b.notes) + '</p>' : '') +
      '<div class="row">' + (founder() && b.status === 'requested' ? answerButtons(b) : '') + (b.status !== 'declined' ? '<button class="btn" data-a="evIcs" data-v="' + b.id + '">Add to my calendar</button>' : '') + (canDelete ? '<button class="btn" style="color:var(--red)" data-a="evDel" data-v="' + b.id + '">Delete</button>' : '') + '<button class="btn" data-a="closeM">Close</button></div>');
  };
  var answerButtons = function (b) { return '<button class="btn pri" data-a="evAnswer" data-v="' + b.id + '|accepted">Accept</button><button class="btn" data-a="evAnswer" data-v="' + b.id + '|declined">Decline</button>'; };
  ACT.evAnswer = async function (v) {
    var p = v.split('|'), r = await sb().from('calendar_bookings').update({ status: p[1] }).eq('id', Number(p[0]));
    if (r.error) { toast(r.error.message); return; }
    closeM(); toast(STATE[p[1]]); await load(); render();
  };
  // a calendar file that Google, Apple and Outlook calendars can all open
  function ics(b) {
    var clean = function (s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1'); };
    var stamp = function (d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); };
    var when;
    if (b.time) { var s = new Date(b.date + 'T' + b.time + ':00'); when = ['DTSTART:' + stamp(s), 'DTEND:' + stamp(new Date(s.getTime() + 36e5))]; }
    else when = ['DTSTART;VALUE=DATE:' + b.date.replace(/-/g, '')];
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GoXL//GoXL OS//EN', 'BEGIN:VEVENT', 'UID:booking-' + b.id + '@goxl.in', 'DTSTAMP:' + stamp(new Date())].concat(when, ['SUMMARY:' + clean(b.title), 'DESCRIPTION:' + clean(b.notes), 'END:VEVENT', 'END:VCALENDAR', '']).join('\r\n');
  }
  ACT.evIcs = function (id) {
    var b = list.filter(function (x) { return String(x.id) === String(id); })[0]; if (!b) return;
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics(b)], { type: 'text/calendar' }));
    a.download = 'goxl-event-' + b.date + '.ics';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };
  ACT.evDel = async function (id) {
    var r = await sb().from('calendar_bookings').delete().eq('id', Number(id));
    if (r.error) { toast(r.error.message); return; }
    closeM(); toast('Deleted'); await load(); render();
  };

  /* ---------- staff: add to the existing Calendar page ---------- */
  CK.event = ['Consulting events', '#FCE9F3', '#8C1D5B'];
  CK.tech = ['GoXL Tech', '#E6E8FF', '#2B2F8F'];
  S.cft.event = true; S.cft.tech = true;
  S.ctag = S.ctag || '';
  var items = calEvents;
  calEvents = function () {
    var techLead = {}; (DB.leads || []).forEach(function (l) { if (l.biz === 'GoXL Tech') techLead["ACT.openLead('" + l.id + "')"] = 1; });
    var out = items().map(function (e) { e.tag = techLead[e.a] ? 'tech' : 'company'; return e; });
    list.forEach(function (b) { out.push({ d: D0(b.date), t: label(b), k: b.space === 'tech' ? 'tech' : 'event', x: b.type + (b.by_name ? ' · booked by ' + b.by_name : ''), a: "ACT.evOpen('" + b.id + "')", tag: b.space }); });
    if (lead()) {
      var projects = {}; (DB.tprojects || []).forEach(function (p) { if (p.biz === 'GoXL Tech') projects[p.id] = p.name; });
      (DB.ttasks || []).forEach(function (t) {
        if (projects[t.projectId] && t.status !== 'done' && t.due) out.push({ d: D0(t.due), t: 'Tech · ' + t.title, k: 'tech', x: projects[t.projectId] + ' · ' + (t.who || 'Unassigned'), a: "ACT.tmTask('" + String(t.id).replace(/[^\w-]/g, '') + "')", tag: 'tech' });
      });
    }
    return S.ctag ? out.filter(function (e) { return e.tag === S.ctag; }) : out;
  };
  window.calTag = function (t) { S.ctag = t; render(); };
  var page = PG.calendar;
  PG.calendar = function () {
    fresh();
    var tags = spaces().length > 1 ? '<span class="faint sm">Tag:</span>' + [['', 'All'], ['company', 'Consulting'], ['tech', 'GoXL Tech']].map(function (t) {
      return '<button class="sc ' + (S.ctag === t[0] ? 'on' : '') + '" data-a="evTag" data-v="' + t[0] + '">' + t[1] + '</button>';
    }).join('') : '';
    var bar = '<div class="row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px"><button class="btn pri" data-a="evNew">+ Book event or date</button>' + tags + '</div>';
    var asks = founder() ? list.filter(function (b) { return b.status === 'requested'; }) : [];
    if (asks.length) bar += '<div class="card" style="margin-bottom:14px;border-color:#F5DDA1;background:#FFFBEB"><h3>Meeting requests for you</h3><div class="list">' + asks.map(function (b) {
      return '<div><div class="grow"><div class="ttl">' + esc(b.title) + '</div><div class="faint sm">' + esc((b.by_name || '') + ' · ' + TAG[b.space] + ' · ' + fdy(D0(b.date)) + (b.time ? ' ' + b.time : '')) + '</div></div><button class="btn sm" data-a="evOpen" data-v="' + b.id + '">Details</button>' + answerButtons(b) + '</div>';
    }).join('') + '</div></div>';
    var h = page(), i = h.indexOf('<div class="row" style="margin-bottom:10px">');
    return i < 0 ? bar + h : h.slice(0, i) + bar + h.slice(i);
  };
  ACT.evTag = function (t) { calTag(t); };

  /* ---------- Tech Member: calendar and overview ---------- */
  function mine(home) {
    var out = list.filter(function (b) { return b.space === 'tech'; }).map(function (b) { return { date: b.date, t: title(b), sub: b.type + (b.by_name ? ' · booked by ' + b.by_name : ''), id: b.id }; });
    (home.tasks || []).forEach(function (t) { if (t.due && t.status !== 'done') out.push({ date: t.due, t: 'Due: ' + t.title, sub: 'My task' }); });
    return out.sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  var rowHTML = function (e) {
    return '<div><span class="pill">' + esc(fd3(e.date)) + '</span><div class="grow"><div class="ttl">' + esc(e.t) + '</div><div class="faint sm">' + esc(e.sub) + '</div></div>' + (e.id ? '<button class="btn sm" data-a="evOpen" data-v="' + e.id + '">Open</button>' : '') + '</div>';
  };
  var fd3 = function (d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'No date'; };
  function memberCalendar(home) {
    fresh();
    var now = new Date(), base = new Date(now.getFullYear(), now.getMonth() + (S.cm || 0), 1), m = base.getMonth();
    var first = addDays(base, -((base.getDay() + 6) % 7)), by = {};
    mine(home).forEach(function (e) { (by[e.date] = by[e.date] || []).push(e); });
    var cells = Array.from({ length: 42 }, function (_, i) { return addDays(first, i); }), today = dk(now);
    var picked = S.cday ? (by[S.cday] || []) : null;
    return hd('Calendar', 'GoXL Tech events and your task dates.', '<button class="btn pri" data-a="evNew">+ Book event or date</button>') +
      '<div class="row" style="margin-bottom:10px"><button class="btn" data-a="evMonth" data-v="-1" aria-label="Previous month">‹</button><b style="min-width:130px;text-align:center">' + base.toLocaleString('en', { month: 'long' }) + ' ' + base.getFullYear() + '</b><button class="btn" data-a="evMonth" data-v="1" aria-label="Next month">›</button></div>' +
      '<div class="cal" style="grid-template-rows:auto repeat(6,minmax(84px,auto))">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (x) { return '<div class="h">' + x + '</div>'; }).join('') +
      cells.map(function (d) {
        var k = dk(d), es = by[k] || [];
        return '<div data-a="evDay" data-v="' + k + '" class="' + (k === today ? 'td' : '') + '" style="cursor:pointer;' + (d.getMonth() !== m ? 'opacity:.5;' : '') + (S.cday === k ? 'outline:2px solid var(--g2);outline-offset:-2px' : '') + '"><b>' + d.getDate() + '</b>' +
          es.slice(0, 3).map(function (e) { return '<span class="ev" style="display:block;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(e.t) + '</span>'; }).join('') + (es.length > 3 ? '<span class="faint sm">+' + (es.length - 3) + ' more</span>' : '') + '</div>';
      }).join('') + '</div>' +
      (picked ? '<div class="card" style="margin-top:14px"><h3>' + esc(fdy(D0(S.cday))) + '</h3><div class="list">' + (picked.map(rowHTML).join('') || '<div class="empty">Nothing on this day.</div>') + '</div></div>' : '');
  }
  ACT.evMonth = function (n) { S.cm = (S.cm || 0) + Number(n); S.cday = null; render(); };
  ACT.evDay = function (d) { S.cday = d; render(); };

  function overview(home, hours) {
    fresh();
    var tasks = home.tasks || [], today = dk(new Date());
    var open = tasks.filter(function (t) { return t.status !== 'done'; });
    var count = function (f) { return open.filter(f).length; };
    var waiting = open.reduce(function (a, t) { return a + (t.blocks || []).filter(function (b) { return b.status !== 'done'; }).length; }, 0);
    var k = function (l, v, tab) { return '<div class="card kpi" style="cursor:pointer" data-a="tmTab" data-v="' + tab + '"><small>' + l + '</small><b class="tnum">' + v + '</b></div>'; };
    var byDue = function (a, b) { return (a.due || '9999').localeCompare(b.due || '9999'); };
    var state = { todo: 'To do', progress: 'In progress', blocked: 'Blocked', review: 'In review' };
    // today: due today or earlier, or already being worked on
    var todays = open.filter(function (t) { return (t.due && t.due <= today) || t.status === 'progress'; }).sort(byDue);
    var next = open.filter(function (t) { return todays.indexOf(t) < 0; }).sort(byDue).slice(0, 5);
    var holding = [], held = [];
    open.slice().sort(byDue).forEach(function (t) {
      var on = (t.deps || []).filter(function (d) { return d.status !== 'done'; });
      if (on.length || t.status === 'blocked') holding.push({ date: t.due, t: t.title, sub: (t.reason ? 'Blocked: ' + t.reason + '. ' : '') + (on.length ? 'Waiting for ' + on.map(function (d) { return d.title + ' (' + (d.who || 'Unassigned') + ')'; }).join(', ') : '') });
      var them = (t.blocks || []).filter(function (b) { return b.status !== 'done'; });
      if (them.length) held.push({ date: t.due, t: t.title, sub: 'Holding up ' + them.map(function (b) { return b.title + ' (' + (b.who || 'Unassigned') + ')'; }).join(', ') });
    });
    var soon = list.filter(function (b) { return b.space === 'tech' && b.status !== 'declined' && b.date >= today; }).slice(0, 6);
    var panel = function (h, rows, empty) { return '<div class="card"><h3>' + h + '</h3><div class="list">' + (rows.join('') || '<div class="empty">' + empty + '</div>') + '</div></div>'; };
    var taskRow = function (t) { return rowHTML({ date: t.due, t: t.title, sub: (t.due && t.due < today ? 'Overdue · ' : '') + (state[t.status] || t.status) }); };
    return hd('Overview', 'Your GoXL Tech work at a glance.') +
      '<div class="grid g3" style="margin-bottom:14px">' + k('Open tasks', open.length, 'tasks') + k('In progress', count(function (t) { return t.status === 'progress'; }), 'tasks') + k('Blocked', count(function (t) { return t.status === 'blocked'; }), 'tasks') +
      k('Overdue', count(function (t) { return t.due && t.due < today; }), 'tasks') + k('Others waiting on me', waiting, 'waiting') + k('Hours in last 7 days', Number(hours || 0).toFixed(1), 'tasks') + '</div>' +
      '<div class="grid g2">' + panel('Today', todays.map(taskRow), 'Nothing due today.') + panel('Coming up', next.map(taskRow), 'No other open tasks.') +
      panel('What is blocking me', holding.map(rowHTML), 'Nothing is blocking you.') + panel('Who is waiting on me', held.map(rowHTML), 'Nobody is waiting on you.') +
      panel('Upcoming Tech events', soon.map(function (b) { return rowHTML({ date: b.date, t: title(b), sub: b.type, id: b.id }); }), 'Nothing booked yet.') + '</div>';
  }

  window.GXEvents = { load: load, calendar: memberCalendar, overview: overview };
})();
