/* Team daily work, shown at the top of Team Hub:
 *  - attendance: recorded the first time a team member opens GoXL OS each day (table 'attendance', server time);
 *  - "What I did today" with documents, and "I'm done for the day";
 *  - "Add daily tasks": several tasks for one person in one go;
 *  - "Split a project": GoXL Intelligence drafts tasks by role and workload; a person checks them before they are created.
 * Loaded after teamtasks.js and teamhub.js. */
(function () {
  'use strict';
  var A = { rows: [], at: 0, err: '', day: '', busy: false };
  var LEADS = ['Super Admin', 'Founder / Director', 'Project Manager'];
  var el = function (id) { return document.getElementById(id); };
  var today = function () { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()); };
  var clock = function (ts) { return ts ? new Date(ts).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : ''; };
  var dur = function (a, b) { var m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)); return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; };
  var dayOf = function (ts) { return ts ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts)) : ''; };
  var live = function () { return !window.GX_DEMO && window.GX_ME && !GX_ME.isClient && window.GXStore && GXStore.sb; };
  var onHub = function () { return S.page === 'tasks' && S.tmode === 'hub' && !S.portal; };
  var nid = function (i) { return 'TT-' + Date.now().toString(36).toUpperCase() + i + Math.random().toString(36).slice(2, 5).toUpperCase(); };
  var me = function () { return (window.GX_ME && GX_ME.name) || 'Viraj Desai'; };

  // ---- projects (GoXL Consulting and GoXL Tech)
  var BIZ = ['GoXL Consulting', 'GoXL Tech'], bizF = 'all';
  var projects = function () { return DB.tprojects || (DB.tprojects = []); };
  function isLead() {
    var u = S.as && DB.users.filter(function (x) { return x.id === S.as; })[0];
    var role = u ? u.role : window.GX_ME ? GX_ME.role : 'Super Admin';
    return LEADS.indexOf(role) >= 0;
  }
  var bizOptions = function () { return BIZ.map(function (b) { return '<option>' + b + '</option>'; }).join(''); };
  function makeProject(name, biz, notes) {
    var found = projects().filter(function (p) { return p.name.toLowerCase() === name.toLowerCase() && p.biz === biz; })[0];
    if (found) return found;
    var p = { id: 'TP-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(), name: name, biz: biz, notes: notes || '', status: 'Active', by: me(), created: TODAY_ISO };
    projects().unshift(p); return p;
  }
  function projectCard() {
    var list = projects().filter(function (p) { return bizF === 'all' || p.biz === bizF; });
    var rows = list.map(function (p) {
      var ts = (DB.ttasks || []).filter(function (t) { return t.projectId === p.id; }), done = ts.filter(function (t) { return t.status === 'done'; }).length;
      var who = ts.map(function (t) { return t.who; }).filter(function (n, i, a) { return n && a.indexOf(n) === i; });
      return '<tr><td><b>' + esc(p.name) + '</b><div class="faint sm">' + esc(p.notes || '') + '</div></td><td>' + esc(p.biz) + '</td><td class="tnum">' + done + ' of ' + ts.length + ' done</td><td>' + esc(who.join(', ')) + '</td><td>' + (isLead() ? '<button class="btn sm" data-a="dwToggle" data-v="' + p.id + '">' + (p.status === 'Done' ? 'Reopen' : 'Close project') + '</button>' : esc(p.status)) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">No projects yet.</td></tr>';
    var chips = ['all'].concat(BIZ).map(function (b) { return '<button class="sc ' + (bizF === b ? 'on' : '') + '" data-a="dwBiz" data-v="' + b + '">' + (b === 'all' ? 'Both' : b) + '</button>'; }).join('');
    return '<div class="card tw" style="margin-bottom:14px"><h3>Projects</h3><div class="row" style="margin-bottom:8px">' + chips + '</div><table><thead><tr><th>Project</th><th>Business</th><th>Progress</th><th>Team</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  ACT.dwBiz = function (v) { bizF = v; render(); };
  ACT.dwToggle = function (id) {
    var p = projects().filter(function (x) { return x.id === id; })[0]; if (!p || !isLead()) return;
    p.status = p.status === 'Done' ? 'Active' : 'Done'; save(); render();
  };
  ACT.dwNewProject = function () {
    if (!isLead()) return;
    modal('<h2>New project</h2><label class="f">Project name<input id="np-name"></label><label class="f">Business<select id="np-biz">' + bizOptions() + '</select></label><label class="f">Details (optional)<textarea id="np-notes" class="inp" rows="3" style="width:100%"></textarea></label><div class="row"><button class="btn acc" data-a="dwCreateProject">Create project</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.dwCreateProject = function () {
    var n = el('np-name').value.trim(); if (!n) { toast('Give the project a name'); return; }
    makeProject(n, el('np-biz').value, el('np-notes').value.trim()); save(); closeM(); render(); toast('Project created');
  };

  async function load() {
    if (!live() || A.busy) return;
    A.busy = true;
    try {
      var r = await GXStore.sb.from('attendance').select('*').eq('day', today());
      if (r.error) throw r.error;
      A.rows = r.data || []; A.err = '';
    } catch (e) { A.err = 'Attendance could not be loaded.'; }
    A.busy = false; A.at = Date.now();
    // Do not redraw over something the person is typing.
    var note = el('dw-note');
    if (onHub() && !(note && (document.activeElement === note || note.value !== note.defaultValue))) render();
  }

  async function save_(args) {
    var r = await GXStore.sb.rpc('attendance_save', args || {});
    if (r.error) throw r.error;
    await load();
  }

  // First visit of the day records attendance. Sessions stay signed in, so this runs on open, not only on password login.
  async function checkIn() {
    if (!live()) return;
    var d = today(); if (A.day === d) return;
    A.day = d;
    try { await save_({}); } catch (e) { A.day = ''; }
  }
  var wait = setInterval(function () { if (window.GX_ME) { clearInterval(wait); checkIn(); } }, 1000);
  setInterval(checkIn, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkIn(); });

  function nameOf(id) { var u = (DB.users || []).filter(function (x) { return x.id === id; })[0]; return u ? u.name : (window.GX_ME && GX_ME.id === id ? GX_ME.name : 'Team member'); }
  function taskTimes(name) {
    return (DB.ttasks || []).filter(function (t) { return t.who === name && (dayOf(t.startedAt) === today() || dayOf(t.doneAt) === today() || (t.status === 'progress' && t.startedAt)); })
      .map(function (t) {
        var s = t.startedAt ? (dayOf(t.startedAt) === today() ? '' : 'earlier, ') + clock(t.startedAt) : '';
        return '<div class="sm">' + esc(t.title) + ' <span class="faint">' + (s ? 'start ' + esc(s) : '') + (t.doneAt ? ' · end ' + esc(clock(t.doneAt)) : ' · in progress') + '</span></div>';
      }).join('');
  }
  var links = function (fs) { return (fs || []).map(function (f) { return '<a href="#" data-a="ttFile" data-v="' + esc(f.path || '') + '">📎 ' + esc(f.name) + '</a>'; }).join(' '); };

  function render_() {
    var ed = GXTeamTasks.canEdit();
    var buttons = ed ? '<div class="row" style="margin-bottom:12px"><button class="btn acc" data-a="dwBulk">+ Add daily tasks</button>' + (isLead() ? '<button class="btn" data-a="dwNewProject">+ New project</button><button class="btn" data-a="dwSplit">Split a project</button>' : '') + '</div>' : '';
    buttons += projectCard();
    if (!live()) return buttons + '<div class="card faint sm" style="margin-bottom:14px">Attendance and daily updates work when you are signed in to the live app.</div>';
    if (Date.now() - A.at > 30000) load();
    var mine = A.rows.filter(function (r) { return r.user_id === GX_ME.id; })[0];
    var card = '<div class="card" style="margin-bottom:14px"><h3>My day <span class="faint sm">' + (mine ? 'in at ' + esc(clock(mine.check_in)) + (mine.check_out ? ' · left at ' + esc(clock(mine.check_out)) : '') : 'recording…') + '</span></h3>' +
      '<label class="f">What I did today<textarea id="dw-note" class="inp" rows="3" style="width:100%" maxlength="4000">' + esc(mine ? mine.note : '') + '</textarea></label>' +
      (mine && mine.files.length ? '<div class="sm" style="margin-bottom:8px">' + links(mine.files) + '</div>' : '') +
      (ed ? '<input id="dw-files" type="file" multiple style="margin-bottom:8px">' : '') +
      '<div class="row"><button class="btn pri" data-a="dwSave">Save update</button>' +
      (mine && mine.check_out ? '<button class="btn" data-a="dwOut" data-v="0">I am back</button>' : '<button class="btn" data-a="dwOut" data-v="1">I am done for the day</button>') + '</div></div>';
    var lead = LEADS.indexOf(GX_ME.role) >= 0, table = '';
    if (lead) {
      var seen = {};
      var rows = A.rows.map(function (r) {
        var n = nameOf(r.user_id); seen[n] = 1;
        return '<tr><td><b>' + esc(n) + '</b></td><td class="tnum">' + esc(clock(r.check_in)) + '</td><td class="tnum">' + (r.check_out ? esc(clock(r.check_out)) + ' <span class="faint">(' + esc(dur(r.check_in, r.check_out)) + ')</span>' : '—') + '</td><td>' + (taskTimes(n) || '<span class="faint">—</span>') + '</td><td class="sm" style="white-space:pre-wrap">' + esc(r.note || '') + ' ' + links(r.files) + '</td></tr>';
      }).join('');
      rows += (DB.users || []).filter(function (u) { return u.status === 'Active' && u.role !== 'Client' && !seen[u.name]; })
        .map(function (u) { return '<tr><td>' + esc(u.name) + '</td><td colspan="4" class="faint">Not in yet</td></tr>'; }).join('');
      table = '<div class="card tw" style="margin-bottom:14px"><h3>Team today</h3><table><thead><tr><th>Name</th><th>In</th><th>Out</th><th>Tasks</th><th>Update</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    return buttons + (A.err ? '<div class="card od sm" style="margin-bottom:14px">' + esc(A.err) + '</div>' : '') + card + table;
  }

  ACT.dwSave = async function () {
    var note = el('dw-note').value.trim(), inp = el('dw-files'), mine = A.rows.filter(function (r) { return r.user_id === GX_ME.id; })[0];
    var files = mine ? mine.files.slice() : [];
    try {
      for (var i = 0; inp && i < inp.files.length; i++) {
        var f = inp.files[i]; toast('Uploading…');
        files.push({ name: f.name, path: await GXFiles.put('_team', f), size: f.size });
      }
      el('dw-note').defaultValue = el('dw-note').value; el('dw-note').blur();
      await save_({ p_note: note, p_files: files }); toast('Saved');
    } catch (e) { toast('Not saved: ' + (e.message || e)); }
  };
  ACT.dwOut = async function (v) {
    var note = el('dw-note').value.trim();
    try { el('dw-note').defaultValue = el('dw-note').value; await save_({ p_note: note, p_out: v === '1' }); toast(v === '1' ? 'Marked as done for the day' : 'Welcome back'); }
    catch (e) { toast('Not saved: ' + (e.message || e)); }
  };

  var options = function (cur) { return '<option value="">Unassigned</option>' + GXTeamTasks.people().map(function (p) { return '<option ' + (p === cur ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join(''); };
  function add(list, projectId) {
    var pr = projects().filter(function (p) { return p.id === projectId; })[0];
    var L = DB.ttasks || (DB.ttasks = []);
    list.forEach(function (x, i) { L.unshift({ id: nid(i), title: x.title, notes: x.notes || '', who: x.who, by: me(), pri: x.pri || 'Medium', due: x.due || TODAY_ISO, status: 'todo', created: TODAY_ISO, projectId: pr ? pr.id : undefined, project: pr ? pr.name : undefined }); });
    save(); closeM(); render(); toast(list.length + ' task' + (list.length === 1 ? '' : 's') + ' added');
  }

  ACT.dwBulk = function () {
    if (!GXTeamTasks.canEdit()) return;
    modal('<h2>Add daily tasks</h2><label class="f">For<select id="dw-who">' + options('') + '</select></label><label class="f">Tasks, one per line<textarea id="dw-lines" class="inp" rows="6" style="width:100%"></textarea></label><label class="f">Project (optional)<select id="dw-proj"><option value="">No project</option>' + projects().filter(function (p) { return p.status !== 'Done'; }).map(function (p) { return '<option value="' + p.id + '">' + esc(p.name + ' · ' + p.biz) + '</option>'; }).join('') + '</select></label><label class="f">Due<input id="dw-due" type="date" value="' + TODAY_ISO + '"></label><div class="row"><button class="btn acc" data-a="dwBulkAdd">Add tasks</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.dwBulkAdd = function () {
    var who = el('dw-who').value, lines = el('dw-lines').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!who) { toast('Pick who does these'); return; }
    if (!lines.length) { toast('Type at least one task'); return; }
    add(lines.map(function (t) { return { title: t.slice(0, 200), who: who, due: el('dw-due').value }; }), el('dw-proj').value);
  };

  var draft = [], project = '', biz = BIZ[0];
  ACT.dwSplit = function () {
    if (!GXTeamTasks.canEdit() || !isLead()) return;
    var checks = GXTeamTasks.people().map(function (p) { return '<label class="sm" style="display:inline-flex;gap:5px;margin-right:12px"><input type="checkbox" class="dw-p" value="' + esc(p) + '" checked style="width:auto">' + esc(p) + '</label>'; }).join('');
    modal('<h2>Split a project</h2><label class="f">Project name<input id="dw-name" placeholder="e.g. GoXL OS improvements"></label><label class="f">Business<select id="dw-biz">' + bizOptions() + '</select></label><label class="f">What needs to be done<textarea id="dw-desc" class="inp" rows="5" style="width:100%"></textarea></label><label class="f">Or upload the brief (PDF)<input id="dw-pdf" type="file" accept=".pdf"></label><label class="f">Finish by<input id="dw-end" type="date"></label><div class="f"><span>Share between</span><div>' + checks + '</div></div><div class="row"><button class="btn acc" data-a="dwDraft">Draft tasks</button><button class="btn" data-a="closeM">Cancel</button></div><p class="faint sm">You can check and change every task before it is assigned.</p>', true);
  };
  ACT.dwDraft = async function (_v, btn) {
    var desc = el('dw-desc').value.trim(), pdf = el('dw-pdf').files[0], end = el('dw-end').value;
    var who = [].slice.call(document.querySelectorAll('.dw-p:checked')).map(function (c) { return c.value; });
    project = el('dw-name').value.trim(); biz = el('dw-biz').value;
    if (!project) { toast('Give the project a name'); return; }
    if (!desc && !pdf) { toast('Describe the project or upload the brief'); return; }
    if (!who.length) { toast('Pick at least one person'); return; }
    var roster = who.map(function (n) {
      var t = (DB.team || []).filter(function (m) { return m.n === n; })[0] || {}, u = (DB.users || []).filter(function (x) { return x.name === n; })[0] || {};
      return { name: n, role: t.role || u.role || '', department: t.dept || '', open_tasks: (DB.ttasks || []).filter(function (x) { return x.who === n && x.status !== 'done'; }).length };
    });
    btn.disabled = true; btn.textContent = 'Drafting…';
    try {
      var sample = window.claude && await window.claude.use('sample');
      if (!sample) throw new Error('GoXL Intelligence is not available here');
      var out = await sample.json('Split this project into tasks for a small team. Give each task to the person whose role fits it, and keep the total effort as equal as the roles allow, allowing for the open tasks each already has. Today is ' + TODAY_ISO + (end ? ', the project must finish by ' + end : '') + '. Return only JSON: {"tasks":[{"title":"","who":"","due":"YYYY-MM-DD","priority":"High|Medium|Low","notes":""}]}. Use only these people:\n' + JSON.stringify(roster) + '\nProject: ' + project + '\n' + desc, { pdfs: pdf ? [pdf] : [], feature: 'plan', maxTokens: 6000 });
      draft = ((out && out.tasks) || []).filter(function (t) { return t && t.title; }).slice(0, 60).map(function (t) {
        return { title: String(t.title).slice(0, 200), who: who.indexOf(t.who) >= 0 ? t.who : '', due: /^\d{4}-\d\d-\d\d$/.test(t.due) ? t.due : (end || TODAY_ISO), pri: ['High', 'Medium', 'Low'].indexOf(t.priority) >= 0 ? t.priority : 'Medium', notes: String(t.notes || '').slice(0, 1000) };
      });
      if (!draft.length) throw new Error('No tasks came back. Add more detail and try again');
      review();
    } catch (e) { btn.disabled = false; btn.textContent = 'Draft tasks'; toast(e.message || String(e)); }
  };
  function review() {
    modal('<h2>' + esc(project) + ': check the tasks</h2><div class="tw"><table><thead><tr><th></th><th>Task</th><th>Who</th><th>Due</th></tr></thead><tbody>' + draft.map(function (t, i) {
      return '<tr><td><input type="checkbox" id="dr-on' + i + '" checked style="width:auto"></td><td><input id="dr-t' + i + '" value="' + esc(t.title) + '" style="min-width:220px;width:100%"><div class="faint sm">' + esc(t.notes) + '</div></td><td><select id="dr-w' + i + '">' + options(t.who) + '</select></td><td><input id="dr-d' + i + '" type="date" value="' + esc(t.due) + '"></td></tr>';
    }).join('') + '</tbody></table></div><div class="row" style="margin-top:12px"><button class="btn acc" data-a="dwAssign">Assign tasks</button><button class="btn" data-a="closeM">Cancel</button></div>', true);
  }
  ACT.dwAssign = function () {
    var list = draft.map(function (t, i) { return el('dr-on' + i).checked ? { title: el('dr-t' + i).value.trim(), who: el('dr-w' + i).value, due: el('dr-d' + i).value, pri: t.pri, notes: t.notes } : null; }).filter(function (t) { return t && t.title; });
    if (!list.length) { toast('Tick at least one task'); return; }
    add(list, makeProject(project, biz).id);
  };

  window.GXDaily = { render: render_ };
})();
