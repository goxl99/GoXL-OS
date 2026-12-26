/* Client filter: one switch in the top bar that limits the Calendar, Meetings, Tasks, Invoices, Payments, Expenses,
 * Bills, Documents, Support, Reports and the other client pages to a single client. It works by building the page from
 * a filtered view of the data and putting the full data back straight after, so nothing is ever removed or saved
 * filtered: a save that happens while the page is being built is held and run once the full data is back.
 * Loaded after app.js (and after the other page wrappers). */
(function () {
  'use strict';
  var KEY = 'goxl.clientFilter';
  var PAGES = ['overview', 'tasks', 'calendar', 'support', 'clients', 'projects', 'meetings', 'preport', 'invoices', 'payments', 'expenses', 'bills', 'accdash', 'documents', 'reports'];
  var el = function (id) { return document.getElementById(id); };
  var X = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var staff = function () { return !(window.GX_ME && GX_ME.isClient); };
  try { S.fc = localStorage.getItem(KEY) || ''; } catch (e) { S.fc = S.fc || ''; }

  function active() {
    if (!S.fc || S.portal || S.ca || !staff() || PAGES.indexOf(S.page) < 0) return null;
    if (['clients', 'projects', 'preport'].indexOf(S.page) >= 0 && S.cid && S.cid !== S.fc) return null;   // a client page of another client
    return DB.clients.filter(function (c) { return c.id === S.fc; })[0] || null;
  }
  function buildSelect() {
    var top = el('top'); if (!top || !staff()) return;
    var s = el('cfSel');
    if (!s) {
      s = document.createElement('select'); s.id = 'cfSel'; s.className = 'inp'; s.title = 'Show one client everywhere'; s.setAttribute('aria-label', 'Client filter');
      s.style.cssText = 'max-width:200px;margin-left:8px'; s.onchange = function () { setFilter(s.value); };
      var gs = el('gs'); gs.parentNode.insertBefore(s, gs.nextSibling);
    }
    var want = '<option value="">All clients</option>' + DB.clients.map(function (c) { return '<option value="' + X(c.id) + '"' + (c.id === S.fc ? ' selected' : '') + '>' + X(c.name) + '</option>'; }).join('');
    if (s.getAttribute('data-sig') !== want) { s.innerHTML = want; s.setAttribute('data-sig', want); }
    s.value = DB.clients.some(function (c) { return c.id === S.fc; }) ? S.fc : '';
    s.style.borderColor = s.value ? 'var(--g1)' : '';
  }
  function setFilter(v) {
    S.fc = v || ''; try { if (S.fc) localStorage.setItem(KEY, S.fc); else localStorage.removeItem(KEY); } catch (e) { }
    S.cday = null; render();
  }
  window.GXClientFilter = { set: setFilter };

  var _render = window.render;
  window.render = function () {
    var c = active();
    if (!c) { _render(); afterRender(null); return; }
    var all = { clients: DB.clients, leads: DB.leads, expenses: DB.expenses, bills: DB.bills }, held = false, st = window.GXStore, realSave = st.save;
    DB.clients = [c]; DB.leads = [];
    DB.expenses = (all.expenses || []).filter(function (e) { return e.cid === c.id; });
    DB.bills = (all.bills || []).filter(function (b) { return b.f && b.f.cid === c.id; });
    st.save = function () { held = true; };
    try { _render(); }
    finally { DB.clients = all.clients; DB.leads = all.leads; DB.expenses = all.expenses; DB.bills = all.bills; st.save = realSave; }
    if (held) save();
    afterRender(c);
  };
  function afterRender(c) {
    buildSelect();
    var main = el('main'); if (!main) return;
    var old = document.getElementById('cfBar'); if (old) old.remove();
    if (c) main.insertAdjacentHTML('afterbegin', '<div id="cfBar" class="card" style="margin-bottom:12px;padding:8px 14px;display:flex;gap:10px;align-items:center;border-color:var(--g1)"><span class="sm">Showing only <b>' + X(c.name) + '</b></span><span class="sp"></span><button class="btn sm" data-a="cfAll">Show all clients</button></div>');
  }
  ACT.cfAll = function () { setFilter(''); };

  // new items start on the filtered client
  function pre(name, sel) {
    var f = ACT[name]; if (!f) return;
    ACT[name] = function () {
      var r = f.apply(this, arguments);
      try { var s = S.fc && document.querySelector(sel); if (s && [].some.call(s.options, function (o) { return o.value === S.fc; })) s.value = S.fc; } catch (e) { }
      return r;
    };
  }
  pre('planMeet', '#pm-c'); pre('addTask', '#nc'); pre('startSession', '#sc'); pre('addExp', '#xl');
})();
