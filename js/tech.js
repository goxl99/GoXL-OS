/* GoXL Tech restricted access.
 * - A 'Tech Member' login gets its own small workspace. All its data comes from the tech_* database functions,
 *   which return only that person's work. The rest of the app is never loaded for them.
 * - Team leads get a "GoXL Tech" page: projects, tasks and dependencies, file review, access grants, dashboard.
 * Loaded after teamtasks.js. */
(function () {
  'use strict';
  var LEADS = ['Super Admin', 'Founder / Director', 'Project Manager'];
  var STATUS = { todo: 'To do', progress: 'In progress', blocked: 'Blocked', done: 'Done' };
  var FSTATUS = { uploaded: 'Uploaded', review: 'Waiting for review', approved: 'Approved', changes: 'Changes asked' };
  var el = function (id) { return document.getElementById(id); };
  var sb = function () { return window.GXStore && GXStore.sb; };
  var myRole = function () { return (window.GX_ME && GX_ME.role) || ''; };
  var isLead = function () { return LEADS.indexOf(myRole()) >= 0; };
  var isAdmin = function () { return myRole() === 'Super Admin'; };
  var fd3 = function (iso) { return iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'No date'; };
  var iso = function (d) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d); };
  var spill = function (s) { return pill(STATUS[s] || s, s === 'done' ? 'g' : s === 'progress' ? 'a' : s === 'blocked' ? 'r' : ''); };
  var fpill = function (s) { return pill(FSTATUS[s] || s, s === 'approved' ? 'g' : s === 'changes' ? 'r' : s === 'review' ? 'a' : ''); };
  var fileLink = function (path, name) { return '<a href="#" data-a="tmOpen" data-v="' + esc(path) + '">' + esc(name) + '</a> <button class="btn sm ghost" data-a="tmDownload" data-v="' + esc(path + '|' + name) + '">Download</button>'; };
  var card = function (title, body) { return '<div class="card tw" style="margin-bottom:14px"><h3>' + title + '</h3>' + body + '</div>'; };
  var table = function (head, rows, empty) {
    return '<table><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (rows.join('') || '<tr><td colspan="' + head.length + '" class="empty">' + empty + '</td></tr>') + '</tbody></table>';
  };

  async function call(fn, args) {
    var r = await sb().rpc(fn, args);
    if (r.error) { toast(r.error.message || 'That did not work'); throw r.error; }
    return r.data;
  }

  ACT.tmOpen = async function (path) {
    try { var u = await GXFiles.url(path); if (u) window.open(u, '_blank', 'noopener'); }
    catch (e) { toast('You do not have access to that file'); }
  };

  ACT.tmDownload = async function (v) {
    var i = v.indexOf('|');
    try { await GXFiles.download(v.slice(0, i), v.slice(i + 1)); }
    catch (e) { toast('You do not have access to that file'); }
  };

  /* ---------- dashboard (leads, and anyone granted) ---------- */

  var D = { from: iso(new Date(Date.now() - 29 * 864e5)), to: iso(new Date()), who: '', data: null };
  async function loadDash() { D.data = await call('tech_dashboard', { p_from: D.from, p_to: D.to, p_user: D.who || null }); }
  function dashHTML(people) {
    var d = D.data;
    if (!d) return card('GoXL Tech dashboard', '<p class="muted">Loading…</p>');
    var k = function (l, v) { return '<div class="card kpi"><small>' + l + '</small><b class="tnum">' + v + '</b></div>'; };
    var total = (d.people || []).reduce(function (a, p) { return a + Number(p.hours); }, 0);
    var sel = '<select class="inp" id="tm-who" data-chg="tmd"><option value="">Everyone</option>' +
      (people || d.people || []).map(function (p) { return '<option value="' + p.id + '" ' + (D.who === p.id ? 'selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>';
    return '<div class="row" style="margin-bottom:10px;flex-wrap:wrap"><label class="sm">From <input class="inp" type="date" id="tm-from" data-chg="tmd" value="' + D.from + '"></label><label class="sm">To <input class="inp" type="date" id="tm-to" data-chg="tmd" value="' + D.to + '"></label>' + sel + '</div>' +
      '<div class="grid g3" style="margin-bottom:14px">' + k('Hours on tasks', total.toFixed(1)) + k('Projects', d.projects) + k('Open tasks', d.open) + k('Done', d.done) + k('Overdue', d.overdue) + k('Blocked', d.blocked) + '</div>' +
      card('By person', table(['Person', 'Task hours', 'Check-in hours', 'Status changes', 'Uploads', 'Sent for review'],
        (d.people || []).map(function (p) { return '<tr><td><b>' + esc(p.name) + '</b></td><td class="tnum">' + p.hours + '</td><td class="tnum">' + p.checkin_hours + '</td><td class="tnum">' + p.status_changes + '</td><td class="tnum">' + p.uploads + '</td><td class="tnum">' + p.reviews + '</td></tr>'; }), 'No activity in these dates.'));
  }
  document.addEventListener('change', async function (e) {
    var t = e.target.closest && e.target.closest('[data-chg="tmd"]'); if (!t) return;
    D.from = el('tm-from').value || D.from; D.to = el('tm-to').value || D.to; D.who = el('tm-who').value;
    try { await loadDash(); } catch (x) { return; }
    render();
  });

  /* ---------- member workspace ---------- */

  var M = { tab: 'overview', home: null, day: null, hours: 0 };
  var TABS = [['overview', 'Overview'], ['tasks', 'My tasks'], ['waiting', 'Waiting on me'], ['calendar', 'Calendar'], ['projects', 'My projects'], ['docs', 'My documents']];

  async function loadHome() {
    M.home = await call('tech_home');
    var r = await sb().from('attendance').select('*').eq('day', iso(new Date())).eq('user_id', GX_ME.id).maybeSingle();
    M.day = (r && r.data) || null;
    var h = await sb().rpc('tech_my_hours');
    M.hours = (h && h.data) || 0;
    if (window.GXEvents) await GXEvents.load().catch(function () {});   // the rest of the workspace still works without events
    if (window.GXShare) await GXShare.load().catch(function () {});
  }
  async function reload() { await loadHome(); if (M.tab === 'dash') await loadDash(); drawMember(); }

  function proj(id) { return M.home.projects.filter(function (p) { return p.id === id; })[0]; }
  function others(list) { return list.map(function (o) { return esc(o.title) + ' <span class="faint sm">' + esc(o.who || 'Unassigned') + ' · ' + esc(STATUS[o.status] || o.status) + ' · ' + esc(fd3(o.due)) + '</span>'; }).join('<br>') || '<span class="faint">–</span>'; }

  function taskCard(t) {
    var p = proj(t.projectId), running = M.home.running === t.id;
    var files = M.home.files.filter(function (f) { return f.task_id === t.id; });
    var btn = function (s, l) { return t.status === s ? '' : '<button class="btn sm" data-a="tmStatus" data-v="' + t.id + '|' + s + '">' + l + '</button> '; };
    return '<div class="card" style="margin-bottom:12px" data-task="' + t.id + '"><h3>' + esc(t.title) + ' <span class="sp"></span>' + spill(t.status) + '</h3>' +
      '<div class="faint sm">' + (p ? esc(p.name) + (p.code ? ' · ' + esc(p.code) : '') + ' · ' : '') + 'Due ' + esc(fd3(t.due)) + ' · ' + esc(t.pri || 'Medium') + '</div>' +
      (t.notes ? '<p class="sm">' + esc(t.notes) + '</p>' : '') +
      (t.status === 'blocked' ? '<p class="sm tm-blocked"><b>Blocked:</b> ' + esc(t.reason || '') + '</p>' : '') +
      (t.deps.length ? '<div class="sm" style="margin:8px 0"><b>This depends on</b><br>' + others(t.deps) + '</div>' : '') +
      (files.length ? '<div class="sm" style="margin:8px 0">' + files.map(fileRow).join('') + '</div>' : '') +
      '<div class="row" style="margin-top:10px;flex-wrap:wrap">' + btn('todo', 'To do') + btn('progress', 'In progress') + btn('done', 'Mark done') +
      (t.status === 'done' ? '' : '<button class="btn sm" data-a="tmBlock" data-v="' + t.id + '">' + (t.status === 'blocked' ? 'Change reason' : 'I\'m blocked') + '</button> ') +
      (t.status === 'done' ? '' : '<button class="btn sm ' + (running ? 'pri' : '') + '" data-a="tmTimer" data-v="' + (running ? '' : t.id) + '">' + (running ? 'Stop timer' : 'Start timer') + '</button>') +
      '<label class="btn sm">Upload document<input type="file" class="tm-up" data-task="' + t.id + '" hidden></label></div></div>';
  }
  function fileRow(f) {
    return '<div class="row" style="margin-top:4px">' + fileLink(f.path, f.name) + ' ' + fpill(f.status) +
      (f.status === 'uploaded' || f.status === 'changes' ? ' <button class="btn sm" data-a="tmReview" data-v="' + f.id + '">Send for review</button>' : '') +
      (f.comment ? ' <span class="faint sm">' + esc(f.comment) + '</span>' : '') + '</div>';
  }

  function memberBody() {
    var h = M.home;
    if (window.GXTeam && GXTeam.has(M.tab)) return GXTeam.body(M.tab);
    if (M.tab === 'dash') return hd('Dashboard', 'GoXL Tech') + dashHTML();
    if (M.tab === 'review') return GXShare.reviewTab();
    if (M.tab === 'leads') return GXShare.leadsTab();
    if (M.tab === 'overview') return GXEvents.overview(M.home, M.hours);
    if (M.tab === 'calendar') return GXEvents.calendar(M.home);
    if (M.tab === 'waiting') {
      var rows = [];
      h.tasks.filter(function (t) { return t.status !== 'done'; }).forEach(function (t) {
        t.blocks.forEach(function (o) { rows.push('<tr><td>' + esc(o.title) + '</td><td>' + esc(o.who || 'Unassigned') + '</td><td>' + spill(o.status) + '</td><td>' + esc(fd3(o.due)) + '</td><td><b>' + esc(t.title) + '</b></td></tr>'); });
      });
      return hd('Waiting on me', 'Tasks that cannot move until your work is done.') + card('Blocked by my work', table(['Task', 'Owner', 'Status', 'Due', 'Waiting for my task'], rows, 'Nothing is waiting on you.'));
    }
    if (M.tab === 'projects') {
      return hd('My projects', 'Projects you have been added to.') + card('Projects', table(['Project', 'Client code', 'My tasks'],
        h.projects.map(function (p) { return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(p.code || '–') + '</td><td class="tnum">' + h.tasks.filter(function (t) { return t.projectId === p.id; }).length + '</td></tr>'; }), 'No projects yet.'));
    }
    if (M.tab === 'docs') {
      return hd('My documents', 'Files you uploaded and files shared with you.') +
        card('My uploads', (h.files.map(fileRow).join('') || '<p class="muted">No uploads yet.</p>') + '<div style="margin-top:10px"><label class="btn sm">Upload document<input type="file" class="tm-up" data-task="" hidden></label></div>') +
        card('Shared with me', h.shared.map(function (f) { return '<div>' + fileLink(f.path, f.name) + '</div>'; }).join('') || '<p class="muted">Nothing shared yet.</p>');
    }
    var open = h.tasks.filter(function (t) { return t.status !== 'done'; }), done = h.tasks.filter(function (t) { return t.status === 'done'; });
    var day = M.day || {};
    return hd('My tasks', 'Your work for GoXL Tech.') +
      (open.map(taskCard).join('') || '<div class="card empty">No open tasks.</div>') +
      (done.length ? '<h3>Done</h3>' + done.map(taskCard).join('') : '') +
      card('My day', '<textarea class="inp" id="tm-note" rows="3" style="width:100%" placeholder="What did you work on today?">' + esc(day.note || '') + '</textarea><div class="row" style="margin-top:8px"><button class="btn sm" data-a="tmNote">Save update</button><button class="btn sm" data-a="tmLeave">' + (day.check_out ? 'I am back' : 'Check out') + '</button></div>');
  }

  function drawMember() {
    if (!M.home) return;
    var tabs = TABS.concat(GXShare.tabs(), M.home.dash ? [['dash', 'Dashboard']] : []);
    var item = function (t) { return '<button class="ni ' + (M.tab === t[0] ? 'on' : '') + '" data-a="tmTab" data-v="' + t[0] + '" title="' + t[1] + '"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/></svg><span class="t">' + t[1] + '</span></button>'; };
    el('nav').innerHTML = '<div class="nsec">GOXL TECH</div>' + tabs.map(item).join('') +
      '<div class="nsec">TECH HUB</div>' + GXTeam.tech().map(item).join('') +
      '<div class="nsec">GROWTH</div>' + GXTeam.company().map(item).join('');
    GXTeam.badges();
    el('main').innerHTML = memberBody();
  }

  ACT.tmTab = async function (v) { M.tab = v; if (window.GXTeam && GXTeam.has(v)) GXTeam.show(v); document.body.classList.remove('nav'); if (v === 'dash' && !D.data) { try { await loadDash(); } catch (e) { return; } } drawMember(); window.scrollTo(0, 0); };
  ACT.tmStatus = async function (v) { var p = v.split('|'); await call('tech_set_status', { p_task: p[0], p_status: p[1] }); await reload(); };
  ACT.tmBlock = function (id) {
    modal('<h2>What is blocking you?</h2><label class="f">Reason<textarea id="tm-br" rows="3" maxlength="500"></textarea></label><div class="row"><button class="btn pri" data-a="tmSaveBlock" data-v="' + id + '">Mark as blocked</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tmSaveBlock = async function (id) {
    var why = el('tm-br').value.trim(); if (!why) { toast('Say what is blocking you'); return; }
    await call('tech_set_status', { p_task: id, p_status: 'blocked', p_reason: why }); closeM(); await reload();
  };
  ACT.tmTimer = async function (v) { await call('tech_timer', { p_task: v || null }); await reload(); };
  ACT.tmReview = async function (v) { await call('tech_send_review', { p_file: v }); toast('Sent for review'); await reload(); };
  ACT.tmNote = async function () { await call('attendance_save', { p_note: el('tm-note').value }); toast('Saved'); await reload(); };
  ACT.tmLeave = async function () { await call('attendance_save', { p_note: el('tm-note').value, p_out: !(M.day && M.day.check_out) }); await reload(); };
  document.addEventListener('change', async function (e) {
    var i = e.target; if (!i || !i.classList || !i.classList.contains('tm-up') || !i.files[0]) return;
    var f = i.files[0];
    try {
      toast('Uploading…');
      var path = await GXFiles.put('_tech/' + GX_ME.id, f);
      await call('tech_add_file', { p_task: i.dataset.task || null, p_path: path, p_name: f.name.slice(0, 200) });
      toast('Uploaded'); await reload();
    } catch (x) { toast(x.message || 'Upload failed'); }
  });

  // Called by boot.js instead of loading the app for a Tech Member.
  async function startMember() {
    document.body.classList.add('techuser');
    GXStore.save = function () {};                       // nothing in the main app may write for this login
    render = drawMember;
    if (el('av') && window.GX_ME) el('av').textContent = String(GX_ME.name || '').split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase();
    await loadHome();
    drawMember();
    setInterval(function () {
      var a = document.activeElement;
      if (!document.hidden && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) reload().catch(function () {});
    }, 60000);
  }

  /* ---------- lead page ---------- */

  var L = { loaded: false, grants: [], files: [], dash: false, canDash: false };

  async function loadLead() {
    var g = await sb().from('tech_grants').select('*');
    var f = isLead() ? await sb().from('tech_files').select('*') : { data: [] };
    L.grants = g.data || []; L.files = f.data || [];
    L.canDash = isAdmin() || L.grants.some(function (x) { return x.user_id === GX_ME.id && x.type === 'dash'; });
    if (L.canDash) await loadDash();
    if (isLead()) await GXShare.load().catch(function () {});
    L.loaded = true;
  }
  async function refreshLead() { await loadLead(); render(); }

  var techProjects = function () { return (DB.tprojects || []).filter(function (p) { return p.biz === 'GoXL Tech'; }); };
  var techTasks = function () { var ids = {}; techProjects().forEach(function (p) { ids[p.id] = p; }); return (DB.ttasks || []).filter(function (t) { return ids[t.projectId]; }); };
  var members = function () { return DB.users.filter(function (u) { return u.role === 'Tech Member' && u.status !== 'Disabled'; }); };
  var userName = function (id) { var u = DB.users.filter(function (x) { return x.id === id; })[0]; return u ? u.name : 'Unknown'; };

  // every stored file a lead can share: Tech uploads, team task files and client documents
  function shareable() {
    var out = L.files.map(function (f) { return { path: f.path, name: f.name }; });
    (DB.ttasks || []).forEach(function (t) { (t.files || []).forEach(function (f) { if (f.path) out.push({ path: f.path, name: f.name }); }); });
    (DB.clients || []).forEach(function (c) { (c.docs || []).forEach(function (d) { if (d.path) out.push({ path: d.path, name: c.name + ' · ' + d.name }); }); });
    return out;
  }

  /* ---------- the GoXL Tech settings inside Users & access ---------- */
  var box = null;   // { uid, grants } for the open user dialog; null until read, so Save never removes what it has not shown
  var gkey = function (g) { return g.type + '|' + g.ref + '|' + (g.label || ''); };
  var tick = function (value, label, on) { return '<label style="display:flex;align-items:center;justify-content:flex-start;gap:8px;margin:6px 0;cursor:pointer"><input type="checkbox" class="tm-ac" style="width:auto;margin:0;flex:none" value="' + esc(value) + '"' + (on ? ' checked' : '') + '><span>' + esc(label) + '</span></label>'; };
  function boxInner() {
    var has = {}; box.grants.forEach(function (g) { has[g.type + '|' + g.ref] = true; });
    var docs = box.grants.filter(function (g) { return g.type === 'doc'; });
    return '<h4 style="margin:10px 0 4px">Extra access</h4>' + tick('dash||Tech dashboard', 'Tech dashboard (hours and activity of the Tech team)', has['dash|']) +
      tick('leads||GoXL Tech leads', 'View GoXL Tech leads (view only)', has['leads|']) +
      techProjects().map(function (p) { return tick('project|' + p.id + '|' + p.name, 'Show project: ' + p.name, has['project|' + p.id]); }).join('') +
      docs.map(function (g) { return tick(gkey(g), 'Document: ' + g.label, true); }).join('') +
      '<p class="faint sm">Share a new document from the GoXL Tech page.</p>';
  }
  function accessBox(uid) {
    box = null;
    if (uid && sb()) sb().from('tech_grants').select('*').eq('user_id', uid).then(function (r) {
      if (r.error) { toast(r.error.message); return; }
      box = { uid: uid, grants: r.data || [] };
      if (el('tm-box')) el('tm-box').innerHTML = boxInner();
    });
    return '<div class="mx" style="display:block"><h4 style="margin:0 0 4px">GoXL Tech settings</h4>' +
      '<p class="sm">They can open: Overview, My tasks, Waiting on me, Calendar (Tech events only), My projects, My documents, Project Lab, Tech Chat, Tech Ideas, Tech Learning and Growth Ladder.</p>' +
      '<p class="sm">They cannot open clients, CRM, accounts, team, company documents or company chat.</p>' +
      '<div id="tm-box">' + (uid ? '<p class="faint sm">Loading extra access…</p>' : '<p class="faint sm">Create the login first, then open it to give extra access.</p>') + '</div></div>';
  }
  async function saveAccess(uid) {
    if (!box || box.uid !== uid) return;
    var want = [].slice.call(document.querySelectorAll('.tm-ac')).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
    var wantKey = want.map(function (v) { return v.split('|').slice(0, 2).join('|'); });
    var had = box.grants.map(function (g) { return g.type + '|' + g.ref; });
    for (var i = 0; i < want.length; i++) {
      var p = want[i].split('|');
      if (had.indexOf(p[0] + '|' + p[1]) >= 0) continue;
      var r = await sb().from('tech_grants').insert({ user_id: uid, type: p[0], ref: p[1], label: p.slice(2).join('|') });
      if (r.error) throw r.error;
    }
    for (var j = 0; j < box.grants.length; j++) {
      var g = box.grants[j];
      if (wantKey.indexOf(g.type + '|' + g.ref) >= 0) continue;
      var d = await sb().from('tech_grants').delete().eq('user_id', uid).eq('type', g.type).eq('ref', g.ref);
      if (d.error) throw d.error;
    }
    box = null; L.loaded = false;
  }

  PG.tech = function () {
    if (!L.loaded) { loadLead().then(function () { render(); }); return hd('GoXL Tech') + '<div class="card empty">Loading…</div>'; }
    var out = hd('GoXL Tech', 'Projects, tasks, reviews, access and time.', isLead() ? '<button class="btn" data-a="tmNewProject">+ Project</button> <button class="btn pri" data-a="tmTask" data-v="">+ Task</button>' : '');
    if (L.canDash) out += dashHTML(DB.users.filter(function (u) { return u.role !== 'Client'; }));
    if (!isLead()) return out;
    out += GXShare.leadCard();
    var stuck = techTasks().filter(function (t) { return t.status === 'blocked'; });
    if (stuck.length) out += card('Blocked now', table(['Task', 'Who', 'Why'], stuck.map(function (t) {
      return '<tr class="click" data-a="tmTask" data-v="' + t.id + '"><td><b>' + esc(t.title) + '</b></td><td>' + esc(t.who || 'Unassigned') + '</td><td>' + esc(t.blockedReason || '') + '</td></tr>';
    }), ''));
    var ps = techProjects(), ts = techTasks(), title = {};
    (DB.ttasks || []).forEach(function (t) { title[t.id] = t.title; });
    out += card('Projects', table(['Project', 'Client code', 'Open tasks'], ps.map(function (p) {
      return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(p.code || '–') + '</td><td class="tnum">' + ts.filter(function (t) { return t.projectId === p.id && t.status !== 'done'; }).length + '</td></tr>';
    }), 'No GoXL Tech projects yet.'));
    out += card('Tasks', table(['Task', 'Project', 'Assigned to', 'Status', 'Due', 'Depends on'], ts.map(function (t) {
      var p = ps.filter(function (x) { return x.id === t.projectId; })[0] || {};
      return '<tr class="click" data-a="tmTask" data-v="' + t.id + '"><td><b>' + esc(t.title) + '</b></td><td>' + esc(p.name || '') + '</td><td>' + esc(t.who || 'Unassigned') + '</td><td>' + spill(t.status) + '</td><td>' + esc(fd3(t.due)) + '</td><td class="sm">' + esc((t.deps || []).map(function (d) { return title[d] || ''; }).filter(Boolean).join(', ')) + '</td></tr>';
    }), 'No tasks yet.'));
    var waiting = L.files.filter(function (f) { return f.status === 'review'; });
    out += card('Waiting for review', table(['Document', 'From', 'Task', ''], waiting.map(function (f) {
      return '<tr><td>' + fileLink(f.path, f.name) + '</td><td>' + esc(userName(f.uploaded_by)) + '</td><td>' + esc(title[f.task_id] || '–') + '</td><td class="row"><button class="btn sm acc" data-a="tmApprove" data-v="' + f.id + '">Approve</button><button class="btn sm" data-a="tmChanges" data-v="' + f.id + '">Ask for changes</button></td></tr>';
    }), 'Nothing to review.'));
    if (isAdmin()) {
      var people = DB.users.filter(function (u) { return u.role !== 'Client' && u.role !== 'Super Admin' && u.status !== 'Disabled'; });
      out += card('Access given', table(['Person', 'What', ''], L.grants.map(function (g) {
        var what = g.type === 'dash' ? 'Tech dashboard' : g.type === 'leads' ? 'View GoXL Tech leads' : (g.type === 'project' ? 'Project: ' : 'Document: ') + (g.label || g.ref);
        return '<tr><td>' + esc(userName(g.user_id)) + '</td><td>' + esc(what) + '</td><td><button class="btn sm ghost" data-a="tmRevoke" data-v="' + esc(g.user_id + '|' + g.type + '|' + g.ref) + '">Remove</button></td></tr>';
      }), 'No extra access given.') + '<div style="margin-top:10px"><button class="btn sm pri" data-a="tmGrant">+ Give access</button></div>' +
        (members().length ? '' : '<p class="faint sm">No Tech Member logins yet. Change a person\'s role in Users &amp; access.</p>') + (people.length ? '' : ''));
    }
    return out;
  };

  ACT.tmNewProject = function () {
    var codes = DB.clients.filter(function (c) { return c.code; });
    modal('<h2>New GoXL Tech project</h2><label class="f">Project name<input id="tm-pn"></label><label class="f">Client code<input id="tm-pc" list="tm-codes" placeholder="GXL-C-0001"><datalist id="tm-codes">' +
      codes.map(function (c) { return '<option value="' + esc(c.code) + '">' + esc(c.name) + '</option>'; }).join('') + '</datalist></label><div class="row"><button class="btn pri" data-a="tmSaveProject">Create</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tmSaveProject = function () {
    var n = el('tm-pn').value.trim(); if (!n) { toast('Enter a project name'); return; }
    DB.tprojects.unshift({ id: 'TP-' + Date.now().toString(36).toUpperCase(), name: n, code: el('tm-pc').value.trim(), biz: 'GoXL Tech', notes: '', status: 'Active', by: GX_ME.name, created: TODAY_ISO });
    save(); closeM(); render(); toast('Project created');
  };

  // would making `id` depend on `dep` create a circle?
  function loops(id, dep, seen) {
    if (dep === id) return true;
    if (seen[dep]) return false; seen[dep] = 1;
    var t = (DB.ttasks || []).filter(function (x) { return x.id === dep; })[0];
    return !!t && (t.deps || []).some(function (d) { return loops(id, d, seen); });
  }
  ACT.tmTask = function (id) {
    var ps = techProjects(); if (!ps.length) { toast('Create a project first'); return; }
    var t = (DB.ttasks || []).filter(function (x) { return x.id === id; })[0] || { deps: [] };
    var opt = function (v, l, on) { return '<option value="' + esc(v) + '" ' + (on ? 'selected' : '') + '>' + esc(l) + '</option>'; };
    modal('<h2>' + (t.id ? 'Edit task' : 'New task') + '</h2><label class="f">Title<input id="tm-tt" value="' + esc(t.title || '') + '"></label><div class="grid g2"><label class="f">Project<select id="tm-tp">' +
      ps.map(function (p) { return opt(p.id, p.name, p.id === t.projectId); }).join('') + '</select></label><label class="f">Assigned to<select id="tm-tw">' + opt('', 'Unassigned', !t.who) +
      GXTeamTasks.people().map(function (n) { return opt(n, n, n === t.who); }).join('') + '</select></label><label class="f">Due<input type="date" id="tm-td" value="' + esc(t.due || '') + '"></label><label class="f">Status<select id="tm-ts">' +
      Object.keys(STATUS).map(function (s) { return opt(s, STATUS[s], s === (t.status || 'todo')); }).join('') + '</select></label></div><label class="f">If blocked, why<input id="tm-tb" maxlength="500" value="' + esc(t.blockedReason || '') + '"></label><label class="f">Notes<textarea id="tm-tn" rows="3">' + esc(t.notes || '') + '</textarea></label><label class="f">Depends on<select id="tm-dp" multiple size="5">' +
      techTasks().filter(function (x) { return x.id !== t.id; }).map(function (x) { return opt(x.id, x.title + ' · ' + (x.who || 'Unassigned'), (t.deps || []).indexOf(x.id) >= 0); }).join('') +
      '</select></label><div class="row"><button class="btn pri" data-a="tmSaveTask" data-v="' + (t.id || '') + '">Save</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tmSaveTask = function (id) {
    var title = el('tm-tt').value.trim(); if (!title) { toast('Enter a title'); return; }
    var deps = [].slice.call(el('tm-dp').selectedOptions).map(function (o) { return o.value; });
    if (id && deps.some(function (d) { return loops(id, d, {}); })) { toast('Those tasks would wait on each other'); return; }
    var t = (DB.ttasks || []).filter(function (x) { return x.id === id; })[0];
    if (!t) { t = { id: 'TT-' + Date.now().toString(36).toUpperCase(), by: GX_ME.name, pri: 'Medium', created: TODAY_ISO, status: 'todo' }; DB.ttasks.unshift(t); }
    var status = el('tm-ts').value;
    if (status !== t.status) { if (status === 'done') { t.doneOn = TODAY_ISO; t.doneBy = GX_ME.name; t.doneAt = new Date().toISOString(); } else { delete t.doneOn; delete t.doneBy; delete t.doneAt; } }
    t.title = title; t.projectId = el('tm-tp').value; t.project = (techProjects().filter(function (p) { return p.id === t.projectId; })[0] || {}).name;
    t.who = el('tm-tw').value; t.due = el('tm-td').value; t.status = status; t.notes = el('tm-tn').value.trim(); t.deps = deps;
    var why = el('tm-tb').value.trim(); if (status === 'blocked' && why) t.blockedReason = why; else delete t.blockedReason;
    save(); closeM(); render(); toast('Task saved');
  };

  ACT.tmApprove = async function (id) { await call('tech_review', { p_file: id, p_ok: true, p_comment: '' }); toast('Approved'); await refreshLead(); };
  ACT.tmChanges = function (id) {
    modal('<h2>Ask for changes</h2><label class="f">What should change?<textarea id="tm-rc" rows="3"></textarea></label><div class="row"><button class="btn pri" data-a="tmSendChanges" data-v="' + id + '">Send</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tmSendChanges = async function (id) { await call('tech_review', { p_file: id, p_ok: false, p_comment: el('tm-rc').value.trim() }); closeM(); await refreshLead(); };

  ACT.tmGrant = function () {
    var people = DB.users.filter(function (u) { return u.role !== 'Client' && u.role !== 'Super Admin' && u.status !== 'Disabled'; });
    var what = ['<option value="dash||Tech dashboard">Tech dashboard</option>', '<option value="leads||GoXL Tech leads">View GoXL Tech leads (Tech Members)</option>']
      .concat(techProjects().map(function (p) { return '<option value="project|' + esc(p.id) + '|' + esc(p.name) + '">Project: ' + esc(p.name) + '</option>'; }))
      .concat(shareable().map(function (f) { return '<option value="doc|' + esc(f.path) + '|' + esc(f.name) + '">Document: ' + esc(f.name) + '</option>'; }));
    modal('<h2>Give access</h2><label class="f">Person<select id="tm-gu">' + people.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + ' · ' + esc(u.role) + '</option>'; }).join('') +
      '</select></label><label class="f">What<select id="tm-gw">' + what.join('') + '</select></label><div class="row"><button class="btn pri" data-a="tmSaveGrant">Give access</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tmSaveGrant = async function () {
    var p = el('tm-gw').value.split('|');
    var r = await sb().from('tech_grants').insert({ user_id: el('tm-gu').value, type: p[0], ref: p[1], label: p.slice(2).join('|') });
    if (r.error) { toast(r.error.code === '23505' ? 'They already have that' : r.error.message); return; }
    closeM(); await refreshLead();
  };
  ACT.tmRevoke = async function (v) {
    var p = v.split('|');
    var r = await sb().from('tech_grants').delete().eq('user_id', p[0]).eq('type', p[1]).eq('ref', p.slice(2).join('|'));
    if (r.error) { toast(r.error.message); return; }
    await refreshLead();
  };

  // Nav entry for leads, and for anyone who was given the dashboard.
  var granted = false, asked = false;
  function visible() {
    if (window.GX_DEMO || !window.GX_ME || GX_ME.isClient || S.as) return false;
    return isLead() || granted;
  }
  var draw = render;
  render = function () {
    draw();
    if (document.body.classList.contains('techuser') || S.portal) return;
    if (!asked && window.GX_ME && !window.GX_DEMO && !isLead() && !GX_ME.isClient && sb()) {
      asked = true;
      sb().from('tech_grants').select('*').then(function (r) { if ((r.data || []).some(function (g) { return g.user_id === GX_ME.id && g.type === 'dash'; })) { granted = true; render(); } });
    }
    var nav = el('nav');
    if (visible() && nav && !nav.querySelector('[data-v="tech"]')) {
      nav.insertAdjacentHTML('beforeend', '<div class="nsec">GOXL TECH</div><button class="ni ' + (S.page === 'tech' ? 'on' : '') + '" data-a="nav" data-v="tech" title="GoXL Tech"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/></svg><span class="t">GoXL Tech</span></button>');
    }
  };

  window.GXTech = { startMember: startMember, accessBox: accessBox, saveAccess: saveAccess, reload: reload, visible: visible, tab: function () { return M.tab; } };
})();
