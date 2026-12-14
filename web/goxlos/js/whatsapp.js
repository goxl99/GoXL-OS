/* WhatsApp inbox inside Communication. Messages live in the whatsapp_messages table (written only by the `whatsapp`
 * edge function); this file reads them, shows a thread per person, and asks the function to send replies.
 * No WhatsApp token is ever in the browser. Loaded after app.js (uses S, DB, C, esc, toast, render, ACT, INTEG, AFTER, pill). */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var WA = { rows: [], loaded: false, loading: false, err: '', setup: true, sel: null, draft: {}, tplMode: false, tp: '', busy: false, unread: 0, status: null };
  var DAY = 24 * 60 * 60 * 1000;
  var d10 = function (s) { return String(s || '').replace(/\D/g, '').slice(-10); };
  var dig = function (s) { return String(s || '').replace(/\D/g, ''); };
  var live = function () { return !window.GX_DEMO && window.GXStore && GXStore.sb && window.GX_ME && !GX_ME.isClient; };
  var fmt = function (ts) { try { return new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };

  /* ---------------------------------------------------------------- talking to Supabase and the function */
  async function call(route, body) {
    var cfg = GXStore.cfg, sess = await GXStore.sb.auth.getSession();
    var token = sess.data && sess.data.session && sess.data.session.access_token;
    if (!token) throw new Error('Please sign in again.');
    var res = await fetch(cfg.supabaseUrl + '/functions/v1/whatsapp/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': cfg.supabaseAnonKey }, body: JSON.stringify(body || {})
    });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok) { var e = new Error(out.message || 'WhatsApp is not available right now.'); e.code = out.code; throw e; }
    return out;
  }

  async function load() {
    if (!live() || WA.loading) return;
    WA.loading = true;
    try {
      var r = await GXStore.sb.from('whatsapp_messages').select('id,wa_id,direction,body,kind,profile_name,status,error,read_at,ts').order('ts', { ascending: false }).limit(1000);
      if (r.error) throw r.error;
      WA.rows = r.data || []; WA.loaded = true; WA.err = ''; WA.setup = true;
    } catch (e) {
      var msg = (e && (e.message || e.details)) || '';
      WA.setup = !(e && (e.code === 'PGRST205' || e.code === '42P01' || /does not exist|schema cache/i.test(msg)));
      WA.err = WA.setup ? 'Could not load WhatsApp messages. ' + msg : '';
      WA.loaded = true;
    }
    WA.loading = false;
    WA.unread = WA.rows.filter(function (m) { return m.direction === 'in' && !m.read_at; }).length;
    refresh();
  }

  async function pollUnread() {
    if (!live() || WA.loading || !can('communication')) return;
    try {
      var r = await GXStore.sb.from('whatsapp_messages').select('id', { count: 'exact', head: true }).eq('direction', 'in').is('read_at', null);
      if (!r.error && typeof r.count === 'number') { var n = r.count; if (n !== WA.unread) { WA.unread = n; badge(); } }
    } catch (e) { /* silent: the badge is a convenience */ }
  }

  function onTab() { return !S.portal && S.page === 'communication' && S.ct === 'wa'; }
  function typing() { var a = document.activeElement; return !!(a && /^(TEXTAREA|INPUT)$/.test(a.tagName) && a.closest && a.closest('#main')); }
  function refresh() { if (onTab() && !typing()) render(); else badge(); }
  function badge() {
    var b = document.querySelector('#nav .ni[data-v="communication"]'); if (!b) return;
    var c = b.querySelector('.cnt'); if (c) c.remove();
    if (WA.unread > 0) b.insertAdjacentHTML('beforeend', '<span class="cnt">' + WA.unread + '</span>');
  }

  /* ---------------------------------------------------------------- threads */
  /* team members (from sign-ins) and "Other people" added in Contacts: { n: name, role, k: their contact record } */
  function people() {
    var c = DB.contacts || {}, out = [];
    teamPeople().forEach(function (m) { var k = c.t && c.t[m.n]; if (k) out.push({ n: m.n, role: m.role, k: k }); });
    (c.o || []).forEach(function (o) { if (o.name) out.push({ n: o.name, role: '', k: o }); });
    return out;
  }
  function threads() {
    var map = {}, byPhone = {};
    WA.rows.forEach(function (m) { (map[m.wa_id] = map[m.wa_id] || { wa: m.wa_id, msgs: [] }).msgs.push(m); });
    DB.clients.forEach(function (c) { var k = DB.contacts && DB.contacts.c && DB.contacts.c[c.id]; if (k && d10(k.phone).length >= 7) byPhone[d10(k.phone)] = c; });
    var teamBy = {};
    people().forEach(function (m) { if (d10(m.k.phone).length >= 7) teamBy[d10(m.k.phone)] = m; });
    var out = Object.keys(map).map(function (id) {
      var t = map[id]; t.msgs.sort(function (a, b) { return a.ts < b.ts ? -1 : 1; });
      t.client = byPhone[d10(t.wa)] || null;
      t.team = t.client ? null : (teamBy[d10(t.wa)] || null);
      var named = t.msgs.filter(function (m) { return m.profile_name; }).pop();
      t.name = t.client ? t.client.name : t.team ? t.team.n : (named ? named.profile_name : '+' + t.wa);
      t.who = t.client ? (t.client.founder || '') : t.team ? (t.team.role ? 'GoXL team' : 'Contact') : (named ? '+' + t.wa : '');
      t.unread = t.msgs.filter(function (m) { return m.direction === 'in' && !m.read_at; }).length;
      t.last = t.msgs[t.msgs.length - 1];
      return t;
    });
    DB.clients.forEach(function (c) {
      var k = DB.contacts && DB.contacts.c && DB.contacts.c[c.id], p = k ? dig(k.phone) : '';
      if (p.length >= 7 && !out.some(function (t) { return d10(t.wa) === d10(p); })) out.push({ wa: p, msgs: [], client: c, name: c.name, who: c.founder || '', unread: 0, last: null });
    });
    people().forEach(function (m) {
      var p = dig(m.k.phone);
      if (p.length >= 7 && !out.some(function (t) { return d10(t.wa) === d10(p); })) out.push({ wa: p, msgs: [], client: null, team: m, name: m.n, who: m.role ? 'GoXL team' : 'Contact', unread: 0, last: null });
    });
    out.sort(function (a, b) { if (!!a.last !== !!b.last) return a.last ? -1 : 1; if (a.last) return a.last.ts < b.last.ts ? 1 : -1; return a.name < b.name ? -1 : 1; });
    return out;
  }
  var lastIn = function (t) { for (var i = t.msgs.length - 1; i >= 0; i--) if (t.msgs[i].direction === 'in') return t.msgs[i]; return null; };
  var windowOpen = function (t) { var m = lastIn(t); return !!m && Date.now() - Date.parse(m.ts) < DAY; };
  var tick = { sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Not delivered', received: '' };

  /* ---------------------------------------------------------------- the tab */
  function bubble(m) {
    var out = m.direction === 'out';
    return '<div class="wa-r ' + (out ? 'o' : 'i') + '"><div class="wa-b"><div>' + esc(m.body).replace(/\n/g, '<br>') + '</div><div class="wa-m">' + fmt(m.ts) +
      (out ? ' · ' + (m.status === 'failed' ? '<span class="od">' + tick.failed + (m.error ? ': ' + esc(m.error) : '') + '</span>' : tick[m.status] || '') : '') + '</div></div></div>';
  }

  function reply(t) {
    var open = windowOpen(t), k = t.client && DB.contacts && DB.contacts.c && DB.contacts.c[t.client.id];
    var warn = '';
    if (t.client && k && dig(k.phone).length === 10) warn = '<p class="od sm">This number has no country code. Add it in Contacts (for India, +91) or WhatsApp will not find the person.</p>';
    if (t.client && k && !k.wa) warn += '<p class="faint sm">Not marked as agreed to WhatsApp in Contacts. Replying to a message they sent you is fine.</p>';
    var tpl = ((function () { try { return localStorage.getItem('gxos.wa.tpl') || ''; } catch (e) { return ''; } })());
    var tplForm = '<div class="grid g3"><label class="f">Approved template name<input id="wa-tn" value="' + esc(tpl) + '" placeholder="e.g. task_reminder" autocomplete="off"></label>' +
      '<label class="f">Language code<input id="wa-tl" value="en" autocomplete="off"></label>' +
      '<label class="f">Variables, separated by commas<input id="wa-tp" value="' + esc(WA.tp || '') + '" placeholder="Fenil, Balance sheet" autocomplete="off"></label></div>' +
      '<div class="row"><button class="btn pri" data-a="waSendTpl"' + (WA.busy ? ' disabled' : '') + '>Send template</button><span class="faint sm">Only templates approved by Meta can start or restart a conversation.</span></div>';
    var remind = t.team && t.team.role ? '<div class="row" style="margin:8px 0"><button class="btn sm" data-a="waRemind">Insert task reminder</button><span class="faint sm">Fills in ' + esc(t.team.n.split(' ')[0]) + '\'s open tasks. Edit before sending.</span></div>' : '';
    if (t.team && !t.team.k.wa) warn += '<p class="faint sm">Not marked as agreed to WhatsApp in Contacts. Tick it once ' + esc(t.team.n.split(' ')[0]) + ' is fine with reminders here.</p>';
    if (!open || WA.tplMode) {
      return warn + remind + (open ? '' : '<p class="sm" style="margin:8px 0">' + (lastIn(t) ? 'It has been more than 24 hours since ' + esc(t.name) + ' last wrote, so WhatsApp only allows an approved template.' : 'Nothing has been received from this number yet, so WhatsApp only allows an approved template to start the conversation.') + '</p>') + tplForm +
        (open ? '<p class="sm"><a href="#" data-a="waTplMode" data-v="0">Write a normal message instead</a></p>' : '');
    }
    return warn + remind + '<textarea id="wa-t" class="inp" rows="3" style="width:100%" placeholder="Write a reply" oninput="GXWA.draft(this.value)">' + esc(WA.draft[t.wa] || '') + '</textarea>' +
      '<div class="row" style="margin-top:8px"><button class="btn pri" data-a="waSend"' + (WA.busy ? ' disabled' : '') + '>' + (WA.busy ? 'Sending…' : 'Send on WhatsApp') + '</button>' +
      '<button class="btn" data-a="waSuggest"' + (WA.busy || WA.sug ? ' disabled' : '') + ' title="GoXL Intelligence reads the conversation and writes a draft. You read it and send it.">' + (WA.sug ? 'Drafting…' : 'Suggest reply') + '</button>' +
      '<span class="faint sm">You can reply freely until ' + fmt(Date.parse(lastIn(t).ts) + DAY) + '. <a href="#" data-a="waTplMode" data-v="1">Use a template</a></span></div>';
  }

  function inbox() {
    if (window.GX_DEMO) return '<div class="card empty"><b style="color:var(--g1)">WhatsApp is not available in demo mode</b><p>When GoXL OS is connected to WhatsApp, messages from clients appear here and you can reply from this page.</p></div>';
    if (!WA.loaded) { if (!WA.loading) setTimeout(load, 0); return '<div class="card empty">Loading WhatsApp messages…</div>'; }
    if (!WA.setup) return '<div class="card empty"><b style="color:var(--g1)">WhatsApp is not set up yet</b><p>The database part is not installed. Ask the GoXL OS administrator to finish the WhatsApp setup, then reload this page.</p></div>';
    if (WA.err) return '<div class="card empty"><b style="color:var(--g1)">Could not load WhatsApp</b><p>' + esc(WA.err) + '</p><button class="btn" data-a="waReload">Try again</button></div>';
    var L = threads();
    if (!L.length) return '<div class="card empty"><b style="color:var(--g1)">No WhatsApp conversations yet</b><p>When a client writes to your WhatsApp Business number, the conversation appears here. To start one yourself, save the client\'s number with country code under Contacts.</p></div>';
    var sel = L.find(function (t) { return t.wa === WA.sel; }) || L.find(function (t) { return d10(t.wa) === d10(WA.sel); }) || L[0];
    if (sel.unread) setTimeout(function () { markRead(sel); }, 0);
    var list = L.map(function (t) {
      return '<div class="click wa-li ' + (t.wa === sel.wa ? 'on' : '') + '" data-a="waPick" data-v="' + esc(t.wa) + '"><span class="ic">' + esc(ini(t.name.replace(/^\+/, ''))) + '</span><div class="grow"><b>' + esc(t.name) + '</b>' +
        '<div class="faint sm">' + (t.last ? esc(t.last.body.slice(0, 48)) : 'No messages yet') + '</div></div>' + (t.unread ? '<span class="cnt" style="margin-left:6px">' + t.unread + '</span>' : (t.last ? '<span class="faint sm">' + fmt(t.last.ts).split(',')[0] + '</span>' : '')) + '</div>';
    }).join('');
    return '<div class="grid g21"><div class="card"><h3>' + esc(sel.name) + ' <span class="sp"></span><span class="faint sm" style="font-weight:400">' + (sel.who ? esc(sel.who) + ' · ' : '') + '+' + esc(sel.wa) + '</span></h3>' +
      '<div class="wa-th" id="wa-th">' + (sel.msgs.length ? sel.msgs.map(bubble).join('') : '<p class="faint sm">No messages yet.</p>') + '</div>' + reply(sel) + '</div>' +
      '<div class="card"><h3>Conversations</h3><div class="list">' + list + '</div></div></div>' +
      '<p class="faint sm" style="margin-top:10px">Numbers are matched to clients from Contacts. Photos, voice notes and documents show as a label here; open them in WhatsApp.</p>';
  }

  async function markRead(t) {
    if (!t || !t.unread || !live()) return;
    t.msgs.forEach(function (m) { if (m.direction === 'in' && !m.read_at) { m.read_at = new Date().toISOString(); } });
    WA.unread = WA.rows.filter(function (m) { return m.direction === 'in' && !m.read_at; }).length;
    badge();
    try { await GXStore.sb.rpc('wa_mark_read', { p_wa: t.wa }); } catch (e) { /* will be retried next time it is opened */ }
    if (onTab() && !typing()) render();
  }

  /* ---------------------------------------------------------------- wire into Communication */
  var _comm = PG.communication;
  PG.communication = function () {
    var out = _comm();
    var tabHtml = '<button class="tab ' + (S.ct === 'wa' ? 'on' : '') + '" data-a="cmTab" data-v="wa">WhatsApp' + (WA.unread ? ' (' + WA.unread + ')' : '') + '</button>';
    out = out.replace(/<button class="tab [^"]*" data-a="cmTab" data-v="auto"/, function (m) { return tabHtml + m; });
    return S.ct === 'wa' ? out + inbox() : out;
  };
  var _tab = ACT.cmTab;
  ACT.cmTab = function (v) { _tab(v); if (v === 'wa') { WA.loaded = WA.loaded && WA.setup; load(); } };

  ACT.waPick = function (v) { WA.sel = v; WA.tplMode = false; render(); var th = $('#wa-th'); if (th) th.scrollTop = th.scrollHeight; };
  ACT.waReload = function () { WA.loaded = false; render(); };
  ACT.waTplMode = function (v, el, ev) { if (ev) ev.preventDefault(); WA.tplMode = v === '1'; render(); };

  function current() { var L = threads(); return L.find(function (t) { return t.wa === WA.sel; }) || L.find(function (t) { return d10(t.wa) === d10(WA.sel); }) || L[0]; }

  async function send(body) {
    var t = current(); if (!t || WA.busy) return;
    WA.busy = true; render();
    try {
      await call('send', Object.assign({ to: t.wa }, body));
      WA.draft[t.wa] = ''; WA.tp = ''; WA.tplMode = false; toast('Sent on WhatsApp');
      WA.busy = false; await load();
    } catch (e) {
      WA.busy = false;
      if (e.code === 'window_closed') { WA.tplMode = true; }
      toast(e.message || 'Could not send the message');
      render();
    }
  }
  ACT.waRemind = function () {
    var t = current(); if (!t || !t.team) return;
    var first = t.team.n.split(' ')[0], mine = allTasks().filter(function (x) { return x.t.who === t.team.n && x.t.status !== 'done'; })
      .sort(function (a, b) { return dayDate(a.c, a.t.due) - dayDate(b.c, b.t.due); }).slice(0, 5);
    if (!mine.length) { toast(first + ' has no open tasks'); return; }
    var line = function (x, sep) { return x.t.title + ' (' + x.c.name + ') due ' + fd(dayDate(x.c, x.t.due)); };
    if (WA.tplMode || !windowOpen(t)) WA.tp = [first, mine.map(function (x) { return line(x).replace(/,/g, ' -'); }).join('; ')].join(', ');
    else WA.draft[t.wa] = 'Hi ' + first + ', a quick reminder from GoXL OS about your open tasks:\n' + mine.map(function (x) { return '• ' + line(x); }).join('\n') + '\nPlease update the status in GoXL OS when done.';
    render();
  };
  // GoXL Intelligence drafts a reply from the conversation. It only fills the box; a person reads it and presses Send.
  ACT.waSuggest = async function () {
    var t = current(); if (!t || WA.sug || WA.busy) return;
    var talk = t.msgs.slice(-12).map(function (m) { return (m.direction === 'in' ? (t.name || 'Client') : 'GoXL') + ': ' + String(m.body || '').slice(0, 600); }).join('\n');
    if (!talk) { toast('There is no conversation to reply to yet'); return; }
    var c = t.client, ctx = '';
    if (c) {
      var open = (c.tasks || []).filter(function (x) { return x.status !== 'done' && x.owner === 'Client'; }).slice(0, 5).map(function (x) { return x.title; });
      ctx = 'About this client: ' + c.name + (c.founder ? ', founder ' + c.founder : '') + '.' + (open.length ? ' Open tasks waiting on them: ' + open.join('; ') + '.' : '') + '\n';
    }
    WA.sug = true; render();
    try {
      var out = await aiText('You write WhatsApp replies for GoXL Consulting Solutions, an entrepreneurial support firm in Vadodara. Reply to the last message from the person below.\n' +
        'Rules: warm, plain and professional; under 70 words; no markdown, no emojis; use only facts that appear in the conversation or the context; never promise a price, date or outcome that is not in them, ask a short question or say you will check instead. Return only the message text, nothing else.\n\n' +
        ctx + 'Conversation (oldest first):\n' + talk, null, 'assistant');
      var text = String(out || '').replace(/^["'\s]+|["'\s]+$/g, '').slice(0, 1500);
      if (!text) throw new Error('empty');
      WA.draft[t.wa] = text; WA.sug = false; render();
      toast('Draft ready. Read it, edit if needed, then send.');
    } catch (e) {
      WA.sug = false; render(); toast(e && e.message === 'empty' ? 'No draft came back. Try again.' : aiErr(e));
    }
  };
  ACT.waSend = function () { var el = $('#wa-t'); var text = el ? el.value.trim() : ''; if (!text) { toast('Write a message first'); return; } send({ text: text }); };
  ACT.waSendTpl = function () {
    var name = ($('#wa-tn') || {}).value || '', lang = ($('#wa-tl') || {}).value || 'en', ps = ($('#wa-tp') || {}).value || '';
    name = name.trim(); if (!name) { toast('Enter the approved template name'); return; }
    try { localStorage.setItem('gxos.wa.tpl', name); } catch (e) { /* ignore */ }
    send({ template: name, lang: lang.trim() || 'en', params: ps.split(',').map(function (x) { return x.trim(); }).filter(Boolean) });
  };

  /* ---------------------------------------------------------------- sidebar badge + background refresh */
  var _R = render;
  render = function () {
    _R(); badge();
    var th = $('#wa-th'); if (th && !th.dataset.sc) { th.scrollTop = th.scrollHeight; th.dataset.sc = '1'; }
  };
  var ticks = 0;
  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    ticks++;
    if (onTab()) load(); else if (ticks % 4 === 0) pollUnread();
  }, 15000);
  setTimeout(pollUnread, 4000);

  /* ---------------------------------------------------------------- Integrations card */
  INTEG.forEach(function (x) { if (/^WhatsApp/.test(x[0])) x[1] = 'Receive client WhatsApp messages in Communication and reply from GoXL OS. Task alerts and reminders go out as approved templates.'; });
  var _ai = AFTER.integrations;
  AFTER.integrations = async function () {
    if (_ai) await _ai();
    var h3 = [].slice.call(document.querySelectorAll('#main .card h3')).filter(function (h) { return /^WhatsApp/.test(h.textContent.trim()); })[0];
    if (!h3) return;
    var tag = h3.querySelector('.pill'), card = h3.closest('.card');
    var set = function (txt, cls) { if (tag) { tag.className = 'pill ' + (cls || ''); tag.textContent = txt; } };
    var note = function (html) { if (card && !card.querySelector('.wa-info')) { var d = document.createElement('div'); d.className = 'wa-info sm'; d.innerHTML = html; card.appendChild(d); } };
    if (window.GX_DEMO || !live()) { set('Not available in demo'); return; }
    try {
      var s = await call('status');
      WA.status = s;
      var full = s.sending && s.receiving;
      set(full ? 'Connected' : s.sending || s.receiving ? 'Partly set up' : 'Not connected', full ? 'g' : s.sending || s.receiving ? 'a' : '');
      note('<div class="faint" style="margin:6px 0">Callback URL to give Meta for the webhook:</div><code style="word-break:break-all;user-select:all">' + esc(s.webhook) + '</code>' +
        (s.missing && s.missing.length ? '<p class="faint" style="margin:8px 0 0">Still to add in Supabase (Edge Function Secrets): ' + s.missing.map(function (m) { return '<code>' + esc(m) + '</code>'; }).join(', ') + '</p>' : '<p class="faint" style="margin:8px 0 0">All four secrets are set.</p>'));
    } catch (e) {
      set('Not connected');
      note('<p class="faint" style="margin:6px 0 0">' + esc((e && e.message) || 'WhatsApp is not available right now.') + '</p>');
    }
  };

  window.GXWA = { draft: function (v) { var t = current(); if (t) WA.draft[t.wa] = v; }, state: WA };
})();
