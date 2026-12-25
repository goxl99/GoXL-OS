/* Team Space: Growth Ladder, Idea Lab, Learning Hub, Team Chat (the company room), and the GoXL Tech Hub: Project Lab,
 * Tech Chat, Tech Ideas, Tech Learning (the tech room: Tech Members and team leads). Never clients.
 * Data comes straight from its own tables (not the DB object); the database decides what each person sees.
 * Loaded after tech.js (which shows these screens to Tech Members too). */
(function () {
  'use strict';
  var PAGES = [['ladder', 'Growth Ladder'], ['ideas', 'Idea Lab'], ['hub', 'Learning Hub'], ['chat', 'Team Chat']];
  var TECH = [['lab', 'Project Lab'], ['tchat', 'Tech Chat'], ['tideas', 'Tech Ideas'], ['thub', 'Tech Learning']];
  var ALL = PAGES.concat(TECH);
  var base = function (p) { return { tchat: 'chat', tideas: 'ideas', thub: 'hub' }[p] || p; };
  var space = function (p) { return TECH.some(function (x) { return x[0] === p; }) ? 'tech' : 'company'; };
  var title = function (p) { return ALL.filter(function (x) { return x[0] === p; })[0][1]; };
  var role = function () { return (window.GX_ME && GX_ME.role) || ''; };
  var isTechMember = function () { return role() === 'Tech Member'; };
  var inTech = function () { return ['Tech Member', 'Super Admin', 'Founder / Director', 'Project Manager'].indexOf(role()) >= 0; };
  // the screens this login gets: Tech Members have only the tech room, plus their own Growth Ladder
  var mineCompany = function () { return isTechMember() ? PAGES.slice(0, 1) : PAGES; };
  var mineTech = function () { return inTech() ? TECH : []; };
  var people = {}, unread = {};
  var TYPES = { book: 'Book', document: 'Document', video: 'Video' };
  var STEP = { todo: 'Not started', progress: 'In progress', done: 'Done' };
  var IDEA = ['New', 'Exploring', 'Building', 'Parked'];
  var D = {}, loading = {}, draft = {}, open = {};
  var el = function (id) { return document.getElementById(id); };
  var sb = function () { return window.GXStore && GXStore.sb; };
  var me = function () { return window.GX_ME || {}; };
  var isAdmin = function () { return me().role === 'Super Admin'; };
  var day = function (at) { return at ? new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''; };
  var time = function (at) { return at ? new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''; };
  var has = function (p) { return ALL.some(function (x) { return x[0] === p; }); };
  var visible = function () { return !window.GX_DEMO && !!window.GX_ME && !GX_ME.isClient && !(window.S && S.as); };
  var current = function () { return document.body.classList.contains('techuser') ? GXTech.tab() : S.page; };
  var val = function (id) { return (el(id) && el(id).value || '').trim(); };
  var keep = function (id) { return esc(draft[id] || ''); };

  async function rows(table, room) {
    var q = sb().from(table).select('*');
    if (room) q = q.eq('space', room);
    var r = await q.order('id', { ascending: false }).limit(500);
    if (r.error) throw r.error;
    return (r.data || []).slice().sort(function (a, b) { return String(a.at || '').localeCompare(String(b.at || '')); });
  }
  async function load(page) {
    var kind = base(page), room = space(page);
    if (kind === 'ladder') D[page] = await rows('ladder_steps');
    if (kind === 'ideas') {
      var v = await sb().from('idea_votes').select('*'); if (v.error) throw v.error;
      D[page] = { list: await rows('ideas', room), votes: v.data || [], comments: await rows('idea_comments') };
    }
    if (kind === 'hub') D[page] = await rows('hub_items', room);
    if (kind === 'chat') {
      D[page] = await rows('chat_messages', room);
      if (!people[room]) { var n = await sb().rpc('team_people', { p_space: room }); people[room] = (n && n.data) || []; }
    }
  }
  async function refresh(page) {
    if (loading[page]) return;
    loading[page] = true;
    try { await load(page); if (current() === page) paint(page); }
    catch (e) { toast(e.message || 'Could not load. Try again.'); }
    loading[page] = false;
  }
  function paint(page) {
    var list = el('tc-list');
    if (base(page) === 'chat' && list) {                 // only the messages change, so the box being typed in is left alone
      var atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      list.innerHTML = messages(page);
      markSeen(page);
      if (atEnd) list.scrollTop = list.scrollHeight;
      return;
    }
    render();
    if (el('tc-list')) el('tc-list').scrollTop = el('tc-list').scrollHeight;
  }

  // one write, then reload what is on screen
  async function write(q, ok) {
    var r = await q;
    if (r.error) { toast(r.error.code === '23505' ? 'You already did that' : r.error.message || 'That did not work'); return false; }
    if (ok) toast(ok);
    await refresh(current());
    return true;
  }

  async function upload(folder, inputId) {
    var i = el(inputId);
    return i && i.files && i.files[0] ? GXFiles.put(folder, i.files[0]) : '';
  }
  var link = function (x) {
    var a = x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">Open link</a>' : '';
    var f = x.path ? '<a href="#" data-a="tmOpen" data-v="' + esc(x.path) + '">Open file</a>' : '';
    return [a, f].filter(Boolean).join(' · ');
  };
  var del = function (table, id) { return '<button class="btn sm ghost" data-a="tsDel" data-v="' + table + '|' + id + '">Delete</button>'; };
  var mine = function (x) { return x.by_id === me().id || isAdmin(); };

  /* ---------- Growth Ladder ---------- */
  function step(s, n) {
    var own = s.user_id === me().id;
    var btns = own ? Object.keys(STEP).filter(function (k) { return k !== s.status; }).map(function (k) { return '<button class="btn sm" data-a="tsMark" data-v="' + s.id + '|' + k + '">' + STEP[k] + '</button>'; }).join(' ') : '';
    return '<div class="card ts-item"><div class="row"><b>' + n + '. ' + esc(s.title) + '</b><span class="sp"></span>' + pill(TYPES[s.type] || s.type) + pill(STEP[s.status] || STEP.todo, s.status === 'done' ? 'g' : s.status === 'progress' ? 'a' : '') + '</div>' +
      (s.note ? '<p class="sm">' + esc(s.note) + '</p>' : '') + '<div class="sm">' + link(s) + '</div>' +
      (s.takeaway && !own ? '<p class="sm"><b>Takeaway:</b> ' + esc(s.takeaway) + '</p>' : '') +
      (own ? '<textarea class="inp ts-wide" id="tl-k' + s.id + '" rows="2" placeholder="Your takeaway">' + esc(draft['tl-k' + s.id] !== undefined ? draft['tl-k' + s.id] : s.takeaway) + '</textarea><div class="row">' + btns + '<button class="btn sm pri" data-a="tsMark" data-v="' + s.id + '|' + s.status + '">Save takeaway</button></div>' : '') +
      (isAdmin() ? '<div class="row">' + del('ladder_steps', s.id) + '</div>' : '') + '</div>';
  }
  function ladder() {
    var list = D.ladder, head = hd('Growth Ladder', isAdmin() ? 'Books, documents and videos you have sent, step by step.' : 'Your next steps to grow.', isAdmin() ? '<button class="btn pri" data-a="tsNewStep">+ Send to team</button>' : '');
    var who = {};
    list.forEach(function (s) { (who[s.user_id] = who[s.user_id] || []).push(s); });
    var names = {}; (DB.users || []).forEach(function (u) { names[u.id] = u.name; });
    var groups = Object.keys(who).map(function (id) {
      var done = who[id].filter(function (s) { return s.status === 'done'; }).length;
      return (isAdmin() ? '<h3>' + esc(names[id] || 'Team member') + ' <span class="faint sm">' + done + ' of ' + who[id].length + ' done</span></h3>' : '') + who[id].map(function (s, i) { return step(s, i + 1); }).join('');
    }).join('');
    return head + (groups || '<div class="card empty">Nothing here yet.</div>');
  }

  /* ---------- Idea Lab ---------- */
  function ideas(page) {
    var I = D[page];
    var form = '<div class="card ts-item"><input class="inp ts-wide" id="ti-t" maxlength="200" placeholder="Your idea in one line" value="' + keep('ti-t') + '"><textarea class="inp ts-wide" id="ti-b" rows="3" maxlength="4000" placeholder="What problem does it solve? (optional)">' + keep('ti-b') + '</textarea><div class="row"><button class="btn pri" data-a="tsIdea">Drop idea</button></div></div>';
    var cards = I.list.slice().reverse().map(function (x) {
      var votes = I.votes.filter(function (v) { return v.idea_id === x.id; });
      var voted = votes.some(function (v) { return v.by_id === me().id; });
      var cm = I.comments.filter(function (c) { return c.idea_id === x.id; });
      var status = isAdmin() ? '<select class="inp" data-chg="tsStatus" data-v="' + x.id + '">' + IDEA.map(function (s) { return '<option ' + (s === x.status ? 'selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' : pill(x.status, x.status === 'Building' ? 'g' : x.status === 'Exploring' ? 'a' : '');
      return '<div class="card ts-item"><div class="row"><b>' + esc(x.title) + '</b><span class="sp"></span>' + status + '</div>' +
        (x.body ? '<p class="sm">' + esc(x.body) + '</p>' : '') + '<div class="faint sm">' + esc(x.by_name) + ' · ' + day(x.at) + '</div>' +
        '<div class="row"><button class="btn sm ' + (voted ? 'pri' : '') + '" data-a="tsVote" data-v="' + x.id + '" title="' + esc(votes.map(function (v) { return v.by_name; }).join(', ')) + '">👍 ' + votes.length + '</button><button class="btn sm" data-a="tsComments" data-v="' + x.id + '">Comments ' + cm.length + '</button>' + (mine(x) ? del('ideas', x.id) : '') + '</div>' +
        (open[x.id] ? cm.map(function (c) { return '<div class="sm"><b>' + esc(c.by_name) + '</b> ' + esc(c.body) + '</div>'; }).join('') + '<div class="row"><input class="inp ts-grow" id="ti-c' + x.id + '" maxlength="2000" placeholder="Add a comment" value="' + keep('ti-c' + x.id) + '"><button class="btn sm" data-a="tsComment" data-v="' + x.id + '">Post</button></div>' : '') + '</div>';
    }).join('');
    return hd(title(page), 'Drop an idea. Anyone here can build on it.') + form + (cards || '<div class="card empty">No ideas yet.</div>');
  }

  /* ---------- Learning Hub ---------- */
  function hub(page) {
    var form = '<div class="card ts-item"><input class="inp ts-wide" id="th-t" maxlength="200" placeholder="Title" value="' + keep('th-t') + '"><div class="row"><input class="inp ts-grow" id="th-g" maxlength="60" placeholder="Topic, e.g. AWS, AI, sales" value="' + keep('th-g') + '"><input class="inp ts-grow" id="th-u" placeholder="Link (https://…)" value="' + keep('th-u') + '"></div><textarea class="inp ts-wide" id="th-n" rows="2" maxlength="2000" placeholder="Why is it useful?">' + keep('th-n') + '</textarea><div class="row"><input type="file" id="th-f"><span class="sp"></span><button class="btn pri" data-a="tsShare">Share</button></div></div>';
    var cards = D[page].slice().reverse().map(function (x) {
      return '<div class="card ts-item"><div class="row"><b>' + esc(x.title) + '</b><span class="sp"></span>' + (x.topic ? pill(x.topic) : '') + '</div>' +
        (x.note ? '<p class="sm">' + esc(x.note) + '</p>' : '') + '<div class="sm">' + link(x) + '</div><div class="row"><span class="faint sm">' + esc(x.by_name) + ' · ' + day(x.at) + '</span><span class="sp"></span>' + (mine(x) ? del('hub_items', x.id) : '') + '</div></div>';
    }).join('');
    return hd(title(page), 'Share anything worth learning on the side.') + form + (cards || '<div class="card empty">Nothing shared yet.</div>');
  }

  /* ---------- chat, with @name and @everyone ---------- */
  // what can be typed after @ for each person: full name, and the first name when nobody else has it
  function handles(p, room) {
    var first = p.name.split(/\s+/)[0];
    var shared = (people[room] || []).filter(function (x) { return x.name.split(/\s+/)[0].toLowerCase() === first.toLowerCase(); }).length > 1;
    return shared || first === p.name ? [p.name] : [p.name, first];
  }
  var reEsc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  function mentionRe(names) {
    var list = names.slice().sort(function (a, b) { return b.length - a.length; }).map(function (n) { return reEsc(esc(n)); });
    return new RegExp('(^|\\s)@(' + list.join('|') + ')(?![\\w])', 'gi');
  }
  function mentionsMe(m, room) {
    var myName = me().name || '';
    var self = (people[room] || []).filter(function (p) { return p.id === me().id; })[0] || { name: myName };
    return m.by_id !== me().id && mentionRe(['everyone'].concat(handles(self, room))).test(esc(m.body));
  }
  function marked(body, room) {
    var names = ['everyone'];
    (people[room] || []).forEach(function (p) { names = names.concat(handles(p, room)); });
    return esc(body).replace(mentionRe(names), '$1<b class="ts-at">@$2</b>');
  }
  var seenKey = function (page) { return 'gx.seen.' + me().id + '.' + page; };
  var lastSeen = function (page) { try { return Number(localStorage.getItem(seenKey(page))) || 0; } catch (e) { return 0; } };
  function markSeen(page) {
    var top = (D[page] || []).reduce(function (a, m) { return Math.max(a, m.id); }, 0);
    try { if (top) localStorage.setItem(seenKey(page), String(top)); } catch (e) { }
    if (unread[page]) { unread[page] = 0; badge(page); }
  }
  function badge(page) {
    var b = document.querySelector('#nav [data-v="' + page + '"]'); if (!b) return;
    var x = b.querySelector('.ts-badge'); if (x) x.remove();
    if (unread[page]) b.insertAdjacentHTML('beforeend', '<span class="ts-badge">' + unread[page] + '</span>');
  }
  async function checkMentions() {
    if (document.hidden || !visible()) return;
    var pages = mineCompany().concat(mineTech()).map(function (p) { return p[0]; }).filter(function (p) { return base(p) === 'chat'; });
    for (var i = 0; i < pages.length; i++) {
      var page = pages[i], room = space(page);
      if (current() === page) continue;
      if (!people[room]) { var n = await sb().rpc('team_people', { p_space: room }); people[room] = (n && n.data) || []; }
      var list = await rows('chat_messages', room), seen = lastSeen(page);
      unread[page] = list.filter(function (m) { return m.id > seen && mentionsMe(m, room); }).length;
      badge(page);
    }
  }
  function messages(page) {
    var room = space(page);
    return D[page].map(function (m) {
      var own = m.by_id === me().id;
      return '<div class="bub ' + (own ? 'me' : 'them') + (mentionsMe(m, room) ? ' ts-ping' : '') + '"><div class="faint sm">' + esc(m.by_name) + ' · ' + time(m.at) + (mine(m) ? ' · <a href="#" data-a="tsDel" data-v="chat_messages|' + m.id + '">delete</a>' : '') + '</div>' + marked(m.body, room) + '</div>';
    }).join('') || '<div class="empty">No messages yet. Say hello.</div>';
  }
  function chat(page) {
    var room = space(page);
    var tags = '<button class="btn sm ghost" data-a="tsTag" data-v="everyone">@everyone</button>' + (people[room] || []).filter(function (p) { return p.id !== me().id; })
      .map(function (p) { var h = handles(p, room); return '<button class="btn sm ghost" data-a="tsTag" data-v="' + esc(h[h.length - 1]) + '">@' + esc(h[h.length - 1]) + '</button>'; }).join('');
    return hd(title(page), room === 'tech' ? 'GoXL Tech only. Tag a person, or everyone.' : 'One room for the whole team. Tag a person, or everyone.') +
      '<div class="card"><div class="chat ts-chat" id="tc-list">' + messages(page) + '</div><div class="ts-tags">' + tags + '</div><div class="row" style="margin-top:6px"><input class="inp ts-grow" id="tc-in" maxlength="2000" autocomplete="off" placeholder="Write a message" value="' + keep('tc-in') + '"><button class="btn pri" data-a="tsSend">Send</button></div></div>';
  }

  var VIEW = { ladder: ladder, ideas: ideas, hub: hub, chat: chat };
  function body(page) {
    if (page === 'lab') return GXLab.body();
    if (!D[page]) { refresh(page); return hd(title(page)) + '<div class="card empty">Loading…</div>'; }
    if (base(page) === 'chat') setTimeout(function () { if (current() === page) markSeen(page); }, 0);
    return VIEW[base(page)](page);
  }
  function show(page) { delete D[page]; draft = {}; if (page === 'lab') GXLab.show(); }   // forget, so opening the page reads it again; drafts never follow you into another room

  /* ---------- actions ---------- */
  ACT.tsMark = function (v) {
    var p = v.split('|'), k = el('tl-k' + p[0]);
    delete draft['tl-k' + p[0]];
    return write(sb().rpc('ladder_mark', { p_id: Number(p[0]), p_status: p[1], p_takeaway: k ? k.value.trim() : null }), 'Saved');
  };
  ACT.tsNewStep = function () {
    var people = DB.users.filter(function (u) { return u.role !== 'Client' && u.status !== 'Disabled' && u.id !== me().id; });
    modal('<h2>Send to the team</h2><label class="f">To<select id="tl-w"><option value="">Everyone</option>' + people.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') +
      '</select></label><label class="f">Title<input id="tl-t" maxlength="200"></label><label class="f">Type<select id="tl-y">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '">' + TYPES[k] + '</option>'; }).join('') +
      '</select></label><label class="f">Link<input id="tl-u" placeholder="https://…"></label><label class="f">File<input type="file" id="tl-f"></label><label class="f">Note<textarea id="tl-n" rows="2"></textarea></label><div class="row"><button class="btn pri" data-a="tsSendStep">Send</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  var badLink = function (u) { if (u && !/^https?:\/\//i.test(u)) { toast('Start the link with https://'); return true; } return false; };
  ACT.tsSendStep = async function () {
    var title = val('tl-t'), url = val('tl-u'), to = val('tl-w');
    if (!title) { toast('Enter a title'); return; }
    if (badLink(url)) return;
    var path;
    try { path = await upload('_ladder', 'tl-f'); } catch (e) { toast(e.message || 'Upload failed'); return; }
    var ids = to ? [to] : DB.users.filter(function (u) { return u.role !== 'Client' && u.status !== 'Disabled' && u.id !== me().id; }).map(function (u) { return u.id; });
    var list = ids.map(function (id) { return { user_id: id, title: title, type: val('tl-y'), url: url, path: path, note: val('tl-n') }; });
    if (await write(sb().from('ladder_steps').insert(list), 'Sent')) closeM();
  };
  ACT.tsIdea = async function () {
    var t = val('ti-t'); if (!t) { toast('Write your idea first'); return; }
    var row = { title: t, body: val('ti-b'), space: space(current()) }; delete draft['ti-t']; delete draft['ti-b'];
    await write(sb().from('ideas').insert(row), 'Idea dropped');
  };
  ACT.tsVote = function (id) {
    var voted = D[current()].votes.some(function (v) { return v.idea_id === Number(id) && v.by_id === me().id; });
    return write(voted ? sb().from('idea_votes').delete().eq('idea_id', Number(id)).eq('by_id', me().id) : sb().from('idea_votes').insert({ idea_id: Number(id) }));
  };
  ACT.tsComments = function (id) { open[id] = !open[id]; render(); };
  ACT.tsComment = async function (id) {
    var t = val('ti-c' + id); if (!t) return;
    delete draft['ti-c' + id];
    await write(sb().from('idea_comments').insert({ idea_id: Number(id), body: t }));
  };
  ACT.tsShare = async function () {
    var t = val('th-t'), url = val('th-u');
    if (!t) { toast('Enter a title'); return; }
    if (badLink(url)) return;
    var path;
    try { path = await upload('_hub/' + me().id, 'th-f'); } catch (e) { toast(e.message || 'Upload failed'); return; }
    if (!url && !path) { toast('Add a link or a file'); return; }
    var row = { title: t, topic: val('th-g'), url: url, path: path, note: val('th-n'), space: space(current()) };
    ['th-t', 'th-g', 'th-u', 'th-n'].forEach(function (k) { delete draft[k]; });
    await write(sb().from('hub_items').insert(row), 'Shared');
  };
  ACT.tsSend = async function () {
    var t = val('tc-in'); if (!t) return;
    delete draft['tc-in']; el('tc-in').value = '';
    if (!await write(sb().from('chat_messages').insert({ body: t, space: space(current()) }))) { draft['tc-in'] = t; if (el('tc-in')) el('tc-in').value = t; return; }
    if (el('tc-list')) el('tc-list').scrollTop = el('tc-list').scrollHeight;
  };
  ACT.tsTag = function (name) {
    var i = el('tc-in'); if (!i) return;
    i.value = (i.value && !/\s$/.test(i.value) ? i.value + ' ' : i.value) + '@' + name + ' ';
    draft['tc-in'] = i.value; i.focus();
  };
  ACT.tsDel = function (v) {
    modal('<h2>Delete this?</h2><p class="sm">It will be removed for everyone and cannot be undone.</p><div class="row"><button class="btn" style="background:var(--red);color:#fff;border-color:var(--red)" data-a="tsDel2" data-v="' + esc(v) + '">Delete</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tsDel2 = async function (v) { var p = v.split('|'); closeM(); await write(sb().from(p[0]).delete().eq('id', Number(p[1])), 'Deleted'); };

  document.addEventListener('input', function (e) { var id = e.target && e.target.id; if (/^(tc|ti|th|tl-k)/.test(id || '') && e.target.type !== 'file') draft[id] = e.target.value; });
  document.addEventListener('keydown', function (e) { if (e.target && e.target.id === 'tc-in' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ACT.tsSend(); } });
  document.addEventListener('change', function (e) {
    var t = e.target && e.target.closest && e.target.closest('[data-chg="tsStatus"]'); if (!t) return;
    write(sb().from('ideas').update({ status: t.value }).eq('id', Number(t.dataset.v)), 'Status updated');
  });
  // chat: check for new messages every 5 seconds while it is open
  setInterval(function () { if (!document.hidden && visible() && el('tc-list') && base(current()) === 'chat') refresh(current()); }, 5000);
  setInterval(function () { if (window.GXStore && GXStore.sb) checkMentions().catch(function () {}); }, 15000);

  /* ---------- navigation for staff (Tech Members get these from tech.js) ---------- */
  ALL.forEach(function (p) { PG[p[0]] = function () { return body(p[0]); }; });
  var draw = render, last = null;
  var item = function (p) { return '<button class="ni ' + (S.page === p[0] ? 'on' : '') + '" data-a="nav" data-v="' + p[0] + '" title="' + p[1] + '"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/></svg><span class="t">' + p[1] + '</span></button>'; };
  render = function () {
    if (!document.body.classList.contains('techuser')) { if (S.page !== last && has(S.page)) show(S.page); last = S.page; }
    draw();
    var nav = el('nav');
    if (document.body.classList.contains('techuser') || S.portal || !visible() || !nav || nav.querySelector('[data-v="chat"]')) return;
    nav.insertAdjacentHTML('beforeend', '<div class="nsec">TEAM SPACE</div>' + mineCompany().map(item).join('') +
      (mineTech().length ? '<div class="nsec">GOXL TECH HUB</div>' + mineTech().map(item).join('') : ''));
    Object.keys(unread).forEach(badge);
  };

  window.GXTeam = { company: mineCompany, tech: mineTech, has: has, body: body, show: show, visible: visible, badges: function () { Object.keys(unread).forEach(badge); } };
})();
