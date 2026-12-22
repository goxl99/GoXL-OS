/* Pause, stop or exit a client who has stopped midway, and resume them later. Nothing is deleted.
 *   Paused  - expected back: work leaves the day-to-day views; the client can still sign in.
 *   Stopped - work has halted with no return date: same, shown as Stopped.
 *   Exited  - engagement closed: as above, and the client's portal logins are switched off.
 * Stored on the client as `status` plus `hold` {why, on, back, logins} and `holdLog`.
 * Loaded before clientfilter.js, so that picking one client in the top bar still shows their work. */
(function () {
  'use strict';
  var WORK_PAGES = ['overview', 'tasks', 'calendar', 'meetings', 'projects', 'preport'];
  var el = function (id) { return document.getElementById(id); };
  var isClient = function () { return !!(window.GX_ME && GX_ME.isClient); };
  var canChange = function () {
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {}).clients === 'edit';
  };
  var isAdmin = function () { return !window.GX_ME || GX_ME.role === 'Super Admin'; };

  // Run fn with held clients left out of DB.clients, then put the full list back. Saving waits until then.
  function withoutHeld(fn) {
    var all = DB.clients, st = window.GXStore, realSave = st.save, held = false;
    var keep = all.filter(function (c) { return !onHold(c) || c.id === S.fc; });
    if (keep.length === all.length) return fn();
    DB.clients = keep;
    st.save = function () { held = true; };
    try { return fn(); }
    finally { DB.clients = all; st.save = realSave; if (held) save(); }
  }

  var _render = window.render;
  window.render = function () {
    if (!S.portal && !isClient() && WORK_PAGES.indexOf(S.page) >= 0) withoutHeld(_render); else _render();
    var c = S.portal && C(S.cid), main = el('main');
    if (c && onHold(c) && main) {
      var back = c.hold && c.hold.back ? ' We expect to restart on ' + fd(D0(c.hold.back)) + '.' : '';
      main.insertAdjacentHTML('afterbegin', '<div class="card" style="margin-bottom:12px;border-color:var(--g1)"><b>This engagement is ' + esc(c.status.toLowerCase()) + '.</b><p class="sm" style="margin:4px 0 0">Your records are safe.' + esc(back) + ' Contact GoXL to restart.</p></div>');
    }
  };
  var _ni = notifItems;
  notifItems = function () { return withoutHeld(_ni); };

  var _WS = WS;
  WS = function (c) {
    var h = _WS(c);
    if (!canChange()) return h;
    var btn = onHold(c)
      ? '<button class="btn acc" data-a="holdResume" data-v="' + c.id + '">Resume client</button>'
      : '<button class="btn" data-a="holdAsk" data-v="' + c.id + '">Pause / stop / exit</button>';
    h = h.replace('<button class="btn" data-a="asPortal"', btn + '<button class="btn" data-a="asPortal"');
    if (onHold(c)) {
      var i = c.hold || {};
      var line = esc(c.status) + (i.on ? ' since ' + fd(D0(i.on)) : '') + (i.back ? ' · expected back ' + fd(D0(i.back)) : '') + (i.why ? ' · ' + esc(i.why) : '');
      h = h.replace('<div class="tabs">', '<div class="card" style="margin-bottom:12px;padding:10px 14px">' + pill(c.status, holdCol(c.status)) + ' <span class="sm">' + line + '</span></div><div class="tabs">');
    }
    return h;
  };

  // Clients list: filter by status.
  var _list = PG.clients;
  PG.clients = function () {
    if (S.cid && C(S.cid)) return _list();
    var all = DB.clients, pick = S.cstat || '';
    var names = ['Active', 'Paused', 'Stopped', 'Exited'];
    var chips = '<div class="tabs">' + [''].concat(names).map(function (s) {
      var n = s ? all.filter(function (c) { return c.status === s; }).length : all.length;
      return '<button class="tab ' + (pick === s ? 'on' : '') + '" data-a="holdFilter" data-v="' + s + '">' + (s || 'All') + ' (' + n + ')</button>';
    }).join('') + '</div>';
    var h;
    if (pick) DB.clients = all.filter(function (c) { return c.status === pick; });
    try { h = _list(); } finally { DB.clients = all; }
    return h.replace('<div class="card tw">', chips + '<div class="card tw">');
  };
  ACT.holdFilter = function (s) { S.cstat = s || ''; render(); };

  ACT.holdAsk = function (cid) {
    var c = C(cid); if (!c || !canChange()) return;
    var exit = isAdmin() || !(c.portal || []).length;
    modal('<h2>' + esc(c.name) + ': pause, stop or exit</h2><p class="muted sm">Nothing is deleted. Invoices and payments stay visible, and you can resume at any time.</p>' +
      '<label class="f">What happens<select id="hd-s">' +
        '<option value="Paused">Pause: expected back</option>' +
        '<option value="Stopped">Stop: work halted, no return date</option>' +
        (exit ? '<option value="Exited">Exit: close engagement and switch off their logins</option>' : '') + '</select></label>' +
      (exit ? '' : '<p class="faint sm">Exit switches off client logins, so only a Super Admin can do it.</p>') +
      '<label class="f">Reason<input id="hd-why" maxlength="200" placeholder="e.g. Founder unavailable till March"></label>' +
      '<label class="f">Expected back (pause only, optional)<input id="hd-back" type="date"></label>' +
      '<div class="row"><button class="btn pri" data-a="holdSave" data-v="' + c.id + '">Confirm</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };

  // Turns portal logins off or back on. `list` is [{id, was}].
  async function setLogins(c, list, off) {
    var done = [];
    for (var i = 0; i < list.length; i++) {
      var to = off ? 'Disabled' : list[i].was;
      if (!window.GX_DEMO) await GXAdmin.updateProfile(list[i].id, { status: to });
      (c.portal || []).forEach(function (u) { if (u.id === list[i].id || (!u.id && u.email === list[i].id)) u.status = to; });
      done.push(list[i]);
    }
    return done;
  }

  ACT.holdSave = async function (cid) {
    var c = C(cid); if (!c || !canChange()) return;
    var to = el('hd-s').value, why = el('hd-why').value.trim().slice(0, 200), back = to === 'Paused' ? el('hd-back').value : '';
    if (!why) { toast('Add a short reason'); return; }
    var logins = [];
    if (to === 'Exited') {
      if (!isAdmin() && (c.portal || []).length) return;
      logins = (c.portal || []).filter(function (u) { return u.status !== 'Disabled'; }).map(function (u) { return { id: u.id || u.email, was: u.status || 'Active' }; });
      try { await setLogins(c, logins, true); }
      catch (e) { toast('Could not switch off the logins: ' + (e.message || e)); return; }
    }
    c.status = to;
    c.hold = { why: why, on: TODAY_ISO, back: back, logins: logins };
    c.holdLog = (c.holdLog || []).concat({ d: TODAY_ISO, s: to, why: why }).slice(-20);
    logA(c, 'Client ' + to.toLowerCase() + ': ' + why);
    save(); closeM(); render(); toast(c.name + ' is now ' + to.toLowerCase());
  };

  ACT.holdResume = async function (cid) {
    var c = C(cid); if (!c || !canChange() || !onHold(c)) return;
    var logins = (c.hold && c.hold.logins) || [];
    if (logins.length) {
      if (!isAdmin()) { toast('Only a Super Admin can switch their logins back on'); return; }
      try { await setLogins(c, logins, false); }
      catch (e) { toast('Could not switch the logins back on: ' + (e.message || e)); return; }
    }
    c.status = 'Active'; delete c.hold;
    c.holdLog = (c.holdLog || []).concat({ d: TODAY_ISO, s: 'Active', why: 'Resumed' }).slice(-20);
    logA(c, 'Client resumed.');
    save(); closeM(); render(); toast(c.name + ' is active again');
  };
})();
