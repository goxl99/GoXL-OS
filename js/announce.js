/* Announcements: the Super Admin posts, every signed-in person sees a banner and an Announcements tab.
 * "Read" is remembered per login on this device. If the table is not there yet, nothing shows. */
(function () {
  'use strict';
  if (window.GX_DEMO) return;
  var list = null, loading = false;
  var me = function () { return window.GX_ME; };
  var sb = function () { return window.GXStore && GXStore.sb; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var key = function () { return 'gxos.ann.' + me().id; };
  var seen = function () { try { return JSON.parse(localStorage.getItem(key())) || []; } catch (e) { return []; } };
  var today = function () { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); };
  var live = function (a) { var t = today(); return !a.stopped && (!a.starts_on || a.starts_on <= t) && (!a.ends_on || a.ends_on >= t); };
  var unread = function () { var s = seen(); return (list || []).filter(function (a) { return live(a) && s.indexOf(a.id) < 0; }); };
  var day = function (d) { return new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
  var dates = function (a) { return a.starts_on ? 'From ' + day(a.starts_on) + (a.ends_on ? ' to ' + day(a.ends_on) : '') : ''; };
  var state = function (a) { return a.stopped ? 'Stopped' : live(a) ? 'Showing now' : a.starts_on > today() ? 'Upcoming' : 'Ended'; };
  var mailText = function (a) { return encodeURIComponent('*' + a.title + '*\n' + (a.body || '') + '\n' + dates(a) + '\nhttps://www.goxl.in/goxlos/' + (a.link || '')); };
  function markRead(ids) {
    var s = seen(); ids.forEach(function (id) { if (s.indexOf(id) < 0) s.push(id); });
    try { localStorage.setItem(key(), JSON.stringify(s.slice(-200))); } catch (e) { }
    draw();
  }
  async function load() {
    if (loading || !me() || !sb()) return;
    loading = true;
    try {
      var r = await sb().from('announcements').select('*');
      if (!r.error) list = (r.data || []).filter(function (a) { return a.id; }).sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    } catch (e) { }
    loading = false; draw();
  }
  function tabButton(cls, label) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls + ' annlink'; b.title = 'Announcements'; b.innerHTML = label + '<b class="annc"></b>'; b.onclick = open;
    return b;
  }
  function draw() {
    if (!me() || !list) return;
    var S = window.GXApp && GXApp.S, n = unread().length;
    if (me().isClient) {
      var tabs = document.querySelector('#main .pbanner + .tabs');
      if (tabs && !tabs.querySelector('.annlink')) tabs.appendChild(tabButton('tab', 'Announcements'));
    } else {
      var nav = document.getElementById('nav');
      if (nav && nav.children.length && !(S && S.portal) && !nav.querySelector('.annlink'))
        nav.appendChild(tabButton('ni', '<svg viewBox="0 0 24 24"><path d="M3 10v4h4l8 5V5l-8 5H3z"/><path d="M19 9a4 4 0 010 6"/></svg><span class="t">Announcements</span>'));
    }
    document.querySelectorAll('.annc').forEach(function (c) { c.textContent = n || ''; });
    var main = document.getElementById('main'), top = unread()[0], old = document.getElementById('annbar');
    if (old && (!top || old.dataset.id !== String(top.id))) { old.remove(); old = null; }
    if (!top || old || !main || !main.children.length || (S && S.as)) return;
    var bar = document.createElement('div'); bar.id = 'annbar'; bar.dataset.id = top.id; bar.className = 'card'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<div class="anntext"><b>📣 ' + esc(top.title) + '</b><span>' + esc(top.body) + '</span><small class="faint">' + esc(dates(top)) + '</small></div>' +
      (top.link === 'vision/' ? '<button type="button" class="btn pri" data-go>Start building</button>' : '') + '<button type="button" class="btn" data-x>Dismiss</button>';
    bar.onclick = function (e) {
      if (e.target.closest('[data-go]')) { markRead([top.id]); location.href = 'vision/'; }
      else if (e.target.closest('[data-x]')) markRead([top.id]);
    };
    main.prepend(bar);
  }
  /* first tap counts the people, second tap sends */
  async function email(id, btn) {
    btn.disabled = true;
    var send = !!btn.dataset.sure;
    var r = await sb().functions.invoke('announce-mail', { body: { id: id, send: send } });
    btn.disabled = false;
    if (r.error) {
      var msg = 'Email did not go. Try again.';
      try { msg = (await r.error.context.json()).message || msg; } catch (e) { }
      btn.textContent = msg; return;
    }
    if (!send) { btn.dataset.sure = 1; btn.textContent = 'Tap again to email ' + r.data.count + ' people'; return; }
    await load(); open();
  }
  function close() { var o = document.getElementById('annbox'); if (o) o.remove(); }
  function open() {
    close();
    var admin = me().role === 'Super Admin';
    var o = document.createElement('div'); o.id = 'annbox';
    o.innerHTML = '<div class="card" role="dialog" aria-modal="true" aria-label="Announcements"><h2>Announcements</h2>' +
      (admin ? '<form id="annform"><input class="inp" name="title" maxlength="120" required placeholder="What is new?"><textarea class="inp" name="body" maxlength="600" rows="3" placeholder="One or two lines for everyone"></textarea>' +
        '<div class="row"><label class="sm">From<input class="inp" type="date" name="from" required value="' + today() + '"></label><label class="sm">To (optional)<input class="inp" type="date" name="to"></label></div>' +
        '<label class="sm"><input type="checkbox" name="mail" checked> Also email everyone: team and clients</label>' +
        '<label class="sm"><input type="checkbox" name="vision"> Add a “Start building” button for the Vision Board</label><button class="btn pri" type="submit">Announce to everyone</button><p class="sm" role="status" id="annmsg"></p></form>' : '') +
      ((list || []).map(function (a) {
        return '<article><b>' + esc(a.title) + '</b><p>' + esc(a.body) + '</p><p class="sm faint">' + esc(dates(a)) + ' · ' + state(a) +
          (admin && a.emailed_at ? ' · Emailed to ' + esc(a.emailed_to || 0) : '') + '</p><div class="row">' +
          (a.link === 'vision/' && live(a) ? '<a class="btn pri" href="vision/">Start building</a>' : '') +
          (admin && !a.stopped && state(a) !== 'Ended' ? (a.emailed_at ? '' : '<button type="button" class="btn" data-mail="' + esc(a.id) + '">Email everyone</button>') +
            '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=' + mailText(a) + '">Share on WhatsApp</a>' +
            '<button type="button" class="btn" data-stop="' + esc(a.id) + '">Stop showing</button>' : '') + '</div></article>';
      }).join('') || '<p class="faint">Nothing announced yet.</p>') + '<button type="button" class="btn" data-close>Close</button></div>';
    o.onclick = async function (e) {
      if (e.target === o || e.target.closest('[data-close]')) return close();
      var m = e.target.closest('[data-mail]');
      if (m) return email(m.dataset.mail, m);
      var d = e.target.closest('[data-stop]');
      if (!d) return;
      if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Tap again to stop it for everyone'; return; }
      var r = await sb().from('announcements').update({ stopped: true }).eq('id', d.dataset.stop);
      if (!r.error) { await load(); open(); }
    };
    document.body.appendChild(o);
    var f = document.getElementById('annform');
    if (f) f.onsubmit = async function (e) {
      e.preventDefault();
      var btn = f.querySelector('[type=submit]'); btn.disabled = true;
      if (f.elements.to.value && f.elements.to.value < f.elements.from.value) { btn.disabled = false; document.getElementById('annmsg').textContent = 'The To date is before the From date.'; return; }
      var mail = f.elements.mail.checked, title = f.elements.title.value.trim();
      var r = await sb().from('announcements').insert({ title: title, body: f.elements.body.value.trim(), link: f.elements.vision.checked ? 'vision/' : '', starts_on: f.elements.from.value, ends_on: f.elements.to.value || null });
      if (r.error) { btn.disabled = false; document.getElementById('annmsg').textContent = 'Not posted: ' + r.error.message; return; }
      await load(); open();
      var fresh = mail && list.filter(function (a) { return a.title === title && !a.emailed_at; })[0];
      var b = fresh && document.querySelector('#annbox [data-mail="' + fresh.id + '"]');
      if (b) { b.scrollIntoView({ block: 'center' }); email(fresh.id, b); }
    };
    markRead((list || []).map(function (a) { return a.id; }));
  }
  /* staff also find unread ones under the bell */
  if (typeof notifItems === 'function') {
    var before = notifItems;
    notifItems = function () {
      window.GXAnnounce = open;
      return unread().map(function (a) { return { i: '📣', c: 'a', t: a.title, s: a.body.slice(0, 70), a: 'GXAnnounce()' }; }).concat(before());
    };
  }
  var watch = new MutationObserver(function () { if (list) draw(); else load(); });
  ['nav', 'main'].forEach(function (id) { var el = document.getElementById(id); if (el) watch.observe(el, { childList: true }); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && list) load(); });
  load();
})();
