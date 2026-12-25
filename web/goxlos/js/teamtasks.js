/* Team task board: internal tasks for the GoXL team (not tied to a client). Lives inside the Tasks page behind a
 * "Client tasks | Team tasks" switch. Data is DB.ttasks (org_items kind 'ttask'), synced by store.js like every list.
 * Same permission as the Tasks page: edit access can add, assign, complete and delete; view access only reads.
 * Loaded after app.js (uses S, DB, ACT, PG, esc, hd, pill, toast, modal, closeM, save, render, can, effAs, TODAY_ISO). */
(function () {
  'use strict';
  var COLS = [['todo', 'To do'], ['progress', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
  var PRI = ['High', 'Medium', 'Low'];
  var F = { who: 'all', q: '', showDone: false };

  var list = function () { return DB.ttasks || (DB.ttasks = []); };
  var me = function () { return (window.GX_ME && GX_ME.name) || 'Viraj Desai'; };
  var el = function (id) { return document.getElementById(id); };
  var nid = function () { return 'TT-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(); };
  var find = function (id) { return list().filter(function (t) { return t.id === id; })[0]; };

  // Edit rights follow the Tasks page level: Super Admin always; others need "edit" on tasks.
  function canEdit() {
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {}).tasks === 'edit';
  }

  // People you can assign to: the team list plus any active user (deduped by name).
  function people() {
    var seen = {}, out = [];
    DB.team.map(function (m) { return m.n; }).concat((DB.users || []).filter(function (u) { return u.status !== 'Disabled' && u.role !== 'Client'; }).map(function (u) { return u.name; }))
      .forEach(function (n) { if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; out.push(n); } });
    return out.sort();
  }

  // ---- Repeating tasks: Every day / week / month. When a repeating task is done, the next one is created
  // automatically (same details, next due date). Runs inside save(), so it works wherever a task is completed.
  var REP = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };
  function isoAdd(iso, kind) {
    var d = new Date(iso + 'T00:00:00Z');
    if (kind === 'monthly') { var day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); var last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); }
    else d.setUTCDate(d.getUTCDate() + (kind === 'weekly' ? 7 : 1));
    return d.toISOString().slice(0, 10);
  }
  function nextIso(t) { var n = isoAdd(t.due || TODAY_ISO, t.rep); while (n < TODAY_ISO) n = isoAdd(n, t.rep); return n; }
  function sweep() {
    if (window.GX_ME && GX_ME.isClient) return;
    list().forEach(function (t) {
      if (!REP[t.rep] || t.status !== 'done' || t.nextId) return;
      var n = { id: nid(), title: t.title, notes: t.notes || '', who: t.who || '', by: t.by || me(), pri: t.pri || 'Medium', due: nextIso(t), status: 'todo', created: TODAY_ISO, rep: t.rep };
      t.nextId = n.id; list().unshift(n);
    });
    (DB.clients || []).forEach(function (c) {
      (c.tasks || []).forEach(function (t) {
        if (!REP[t.rep] || t.status !== 'done' || t.nextId) return;
        var step = t.rep === 'daily' ? 1 : t.rep === 'weekly' ? 7 : 30, due = (+t.due || curDay(c)) + step, cd = curDay(c);
        while (due < cd) due += step;
        var n = Object.assign({}, t, { id: nextT(), due: due, status: 'week', doneOn: undefined, evidence: '', answer: '', comments: [], files: [], nextId: undefined });
        t.nextId = n.id; c.tasks.push(n); logA(c, 'Repeating task created for day ' + due + ': ' + t.title);
      });
    });
  }
  var _save = save;
  save = function () { try { sweep(); } catch (e) { } return _save.apply(this, arguments); };

  var isOver = function (t) { return t.status !== 'done' && t.due && t.due < TODAY_ISO; };
  var fdue = function (iso) { if (!iso) return 'No date'; var d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };

  function visible() {
    var q = F.q.trim().toLowerCase();
    return list().filter(function (t) {
      if (F.who !== 'all' && (F.who === '__none' ? t.who : t.who !== F.who)) return false;
      if (q && (t.title + ' ' + (t.notes || '') + ' ' + (t.who || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function card(t, ed) {
    var who = t.who ? esc(t.who) : '<span class="faint">Unassigned</span>';
    var act = '';
    if (ed) {
      if (t.status === 'todo' || t.status === 'blocked') act = '<button class="btn sm" data-a="ttMove" data-v="' + t.id + '|progress">Start</button> ';
      if (t.status !== 'done') act += '<button class="btn sm acc" data-a="ttMove" data-v="' + t.id + '|done">Mark done</button>';
      else act = '<button class="btn sm" data-a="ttMove" data-v="' + t.id + '|todo">Reopen</button>';
    }
    return '<div class="tt-card' + (t.status === 'done' ? ' tt-done' : '') + '" data-tt="' + t.id + '">' +
      '<div class="tt-t"><a href="#" data-a="ttOpen" data-v="' + t.id + '">' + esc(t.title) + '</a>' + (t.project ? ' <span class="faint sm">' + esc(t.project) + '</span>' : '') + (REP[t.rep] ? ' <span class="faint sm" title="Repeats">↻ ' + REP[t.rep] + '</span>' : '') + '</div>' +
      ((t.files && t.files.length) ? '<div class="faint sm" style="margin-top:4px">📎 ' + t.files.length + ' document' + (t.files.length > 1 ? 's' : '') + '</div>' : '') +
      (t.status === 'blocked' && t.blockedReason ? '<div class="tt-n"><b>Blocked:</b> ' + esc(t.blockedReason) + '</div>' : '') +
      (t.notes ? '<div class="tt-n">' + esc(t.notes.length > 110 ? t.notes.slice(0, 110) + '…' : t.notes) + '</div>' : '') +
      '<div class="tt-m"><span class="pd ' + (t.pri || 'Medium') + '"></span><span>' + who + '</span><span class="sp"></span>' +
      (t.status === 'done' ? '<span class="faint">Done ' + esc(t.doneOn ? fdue(t.doneOn) : '') + '</span>' : '<span class="' + (isOver(t) ? 'od' : 'faint') + '">' + esc(fdue(t.due)) + (isOver(t) ? ' · overdue' : '') + '</span>') + '</div>' +
      (act ? '<div class="tt-a">' + act + '</div>' : '') + '</div>';
  }

  function board() {
    var ed = canEdit(), L = visible(), all = list(), mine = all.filter(function (t) { return t.who === me() && t.status !== 'done'; }).length;
    var open = all.filter(function (t) { return t.status !== 'done'; }).length, od = all.filter(isOver).length;
    var sel = '<select class="inp" data-chg="ttf" data-v="who" aria-label="Assigned to"><option value="all">Everyone</option>' +
      people().map(function (p) { return '<option ' + (F.who === p ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') +
      '<option value="__none" ' + (F.who === '__none' ? 'selected' : '') + '>Unassigned</option></select>';
    var cols = COLS.map(function (c) {
      var xs = L.filter(function (t) { return t.status === c[0]; });
      xs.sort(function (a, b) { return c[0] === 'done' ? String(b.doneOn || '').localeCompare(String(a.doneOn || '')) : String(a.due || '9999').localeCompare(String(b.due || '9999')); });
      var shown = c[0] === 'done' && !F.showDone ? xs.slice(0, 5) : xs;
      return '<div class="col" data-st="' + c[0] + '"><h4><span>' + c[1] + '</span><span>' + xs.length + '</span></h4>' +
        (shown.map(function (t) { return card(t, ed); }).join('') || '<div class="faint sm" style="padding:6px 2px">' + (c[0] === 'done' ? 'Nothing completed yet' : 'Nothing here') + '</div>') +
        (c[0] === 'done' && xs.length > 5 ? '<button class="btn sm ghost" data-a="ttShowDone">' + (F.showDone ? 'Show fewer' : 'Show all ' + xs.length) + '</button>' : '') + '</div>';
    }).join('');
    var empty = !all.length ? '<div class="card empty" style="margin-bottom:14px">No team tasks yet.' + (ed ? ' Click <b>+ New team task</b>, pick who does it and when it is due.' : '') + '</div>' : '';
    return modeBar() + hd('Team tasks', 'Work for the GoXL team that is not tied to a client. Assign it, move it along, mark it done.',
      ed ? '<button class="btn acc" data-a="ttNew">+ New team task</button>' : '') +
      '<div class="row" style="margin-bottom:10px"><button class="sc ' + (F.who === me() ? 'on' : '') + '" data-a="ttMine">My tasks <b>' + mine + '</b></button>' +
      '<button class="sc ' + (F.who === 'all' && !F.q ? 'on' : '') + '" data-a="ttAll">All open <b>' + open + '</b></button>' +
      '<span class="sc" style="cursor:default">Overdue <b>' + od + '</b></span></div>' +
      '<div class="row" style="margin-bottom:14px"><input class="inp" placeholder="Search team tasks" value="' + esc(F.q) + '" data-chg="ttf" data-v="q" aria-label="Search team tasks" style="min-width:220px">' + sel + '</div>' +
      empty + '<div class="kb tt-kb">' + cols + '</div>';
  }

  function modeBar() {
    return '<div class="seg tt-mode" style="margin-bottom:12px"><button class="' + (S.tmode === 'team' ? '' : 'on') + '" data-a="ttMode" data-v="client">Client tasks</button>' +
      '<button class="' + (S.tmode === 'team' ? 'on' : '') + '" data-a="ttMode" data-v="team">Team tasks' + (openCount() ? ' (' + openCount() + ')' : '') + '</button>' +
      '<button class="' + (S.tmode === 'hub' ? 'on' : '') + '" data-a="ttMode" data-v="hub">Team Hub</button></div>';
  }
  function openCount() { return list().filter(function (t) { return t.status !== 'done'; }).length; }

  // Wrap the Tasks page: add the switch on top of the client view, or show the team board.
  var _pt = PG.tasks;
  PG.tasks = function () { return S.tmode === 'team' ? board() : S.tmode === 'hub' && window.GXHub ? modeBar() + GXHub.render() : modeBar() + _pt(); };

  ACT.ttMode = function (v) { S.tmode = v === 'team' ? 'team' : v === 'hub' ? 'hub' : 'client'; render(); };
  ACT.ttMine = function () { F.who = me(); F.q = ''; render(); };
  ACT.ttAll = function () { F.who = 'all'; F.q = ''; render(); };
  ACT.ttShowDone = function () { F.showDone = !F.showDone; render(); };

  document.addEventListener('change', function (e) {
    var t = e.target.closest && e.target.closest('[data-chg="ttf"]'); if (!t) return;
    F[t.dataset.v] = t.value; render();
  });

  ACT.ttMove = function (v) {
    if (!canEdit()) { toast('You can view these tasks but not change them'); return; }
    var p = v.split('|'), t = find(p[0]); if (!t) return;
    t.status = p[1];
    if (p[1] !== 'blocked') delete t.blockedReason;
    // start and end times, shown in Team Hub > Team today
    var now = new Date().toISOString();
    if (p[1] === 'progress') t.startedAt = t.startedAt || now;
    if (p[1] === 'done') t.doneAt = now; else delete t.doneAt;
    if (p[1] === 'todo') delete t.startedAt;
    if (p[1] === 'done') { t.doneOn = TODAY_ISO; t.doneBy = me(); } else { delete t.doneOn; delete t.doneBy; }
    save(); render();
    toast(p[1] === 'done' && t.nextId && find(t.nextId) ? 'Marked done. Next one created for ' + fdue(find(t.nextId).due) + ': ' + t.title : p[1] === 'done' ? 'Marked done: ' + t.title : p[1] === 'progress' ? 'Started: ' + t.title : 'Reopened: ' + t.title);
  };

  function form(t) {
    var ps = people(), cur = t ? t.who || '' : '';
    if (cur && ps.indexOf(cur) < 0) ps.unshift(cur);
    return '<label class="f">Task<input id="tt-title" value="' + esc(t ? t.title : '') + '" placeholder="e.g. Send revised proposal to Aspire"></label>' +
      '<label class="f">Details (optional)<textarea id="tt-notes" class="inp" rows="3" style="width:100%">' + esc(t ? t.notes || '' : '') + '</textarea></label>' +
      '<div class="grid g3"><label class="f">Assign to<select id="tt-who"><option value="">Unassigned</option>' + ps.map(function (p) { return '<option ' + (p === cur ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Due date<input id="tt-due" type="date" value="' + esc(t ? t.due || '' : '') + '"></label>' +
      '<label class="f">Priority<select id="tt-pri">' + PRI.map(function (p) { return '<option ' + ((t ? t.pri || 'Medium' : 'Medium') === p ? 'selected' : '') + '>' + p + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="f">Repeat<select id="tt-rep"><option value="">Does not repeat</option>' + Object.keys(REP).map(function (k) { return '<option value="' + k + '"' + (t && t.rep === k ? ' selected' : '') + '>' + REP[k] + '</option>'; }).join('') + '</select></label>' +
      '<p class="faint sm" style="margin:-4px 0 0">When a repeating task is marked done, the next one is created with the next due date.</p>' +
      '<div class="f" style="margin-top:10px"><span>Documents (PDF, PPT, Word, Excel, images)</span>' + fileList(t) +
      '<input id="tt-files" type="file" multiple accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg" style="margin-top:6px"></div>';
  }
  function fileList(t, ro) {
    var fs = (t && t.files) || [];
    return fs.length ? '<ul class="sm" style="margin:6px 0 0;padding-left:18px">' + fs.map(function (f, i) {
      return '<li><a href="#" data-a="ttFile" data-v="' + esc(f.path || '') + '">' + esc(f.name) + '</a> <span class="faint">' + esc(f.by || '') + (f.at ? ' · ' + esc(fdue(f.at)) : '') + '</span>' +
        (t && !ro ? ' <a href="#" style="color:var(--red)" data-a="ttFileDel" data-v="' + t.id + '|' + i + '">remove</a>' : '') + '</li>';
    }).join('') + '</ul>' : '';
  }
  // Upload the files picked in the form to private storage (folder _team) and return the records to keep on the task.
  async function pickFiles() {
    var inp = el('tt-files'), out = [];
    if (!inp || !inp.files.length) return out;
    toast('Uploading…');
    for (var i = 0; i < inp.files.length; i++) {
      var f = inp.files[i];
      var path = window.GXFiles ? await GXFiles.put('_team', f) : '';
      out.push({ name: f.name, path: path, size: f.size, by: me(), at: TODAY_ISO });
    }
    return out;
  }
  ACT.ttFile = function (p) {
    if (!p) { toast('Files are stored when the app is connected to Supabase'); return; }
    ACT.fileOpen(p);
  };
  ACT.ttFileDel = function (v) {
    var a = v.split('|'), t = find(a[0]); if (!t || !canEdit()) return;
    (t.files || []).splice(+a[1], 1); save(); ACT.ttOpen(t.id); toast('Document removed from the task');
  };

  ACT.ttNew = function () {
    if (!canEdit()) { toast('You can view these tasks but not add any'); return; }
    modal('<h2>New team task</h2>' + form(null) + '<div class="row" style="margin-top:12px"><button class="btn acc" data-a="ttCreate">Add task</button><button class="btn" data-a="closeM">Cancel</button></div>');
    setTimeout(function () { var i = el('tt-title'); if (i) i.focus(); }, 30);
  };
  ACT.ttCreate = async function () {
    var title = (el('tt-title').value || '').trim();
    if (!title) { toast('Give the task a name'); return; }
    var who = el('tt-who').value, files;
    try { files = await pickFiles(); } catch (e) { toast('Upload failed: ' + (e.message || e)); return; }
    list().unshift({ files: files.length ? files : undefined, id: nid(), title: title, notes: (el('tt-notes').value || '').trim(), who: who, by: me(), pri: el('tt-pri').value, due: el('tt-due').value || '', status: 'todo', created: TODAY_ISO, rep: el('tt-rep').value || undefined });
    save(); closeM(); render(); toast((who ? 'Task assigned to ' + who : 'Task added'));
  };

  ACT.ttOpen = function (id) {
    var t = find(id); if (!t) return;
    if (!canEdit()) {
      modal('<h2>' + esc(t.title) + '</h2><p class="muted sm">' + esc(t.notes || 'No details.') + '</p><p class="sm">Assigned to <b>' + esc(t.who || 'nobody') + '</b> · due ' + esc(fdue(t.due)) + ' · ' + esc(t.pri || 'Medium') + ' priority</p>' + (t.files && t.files.length ? '<p class="sm"><b>Documents</b></p>' + fileList(t, true) : '') + '<div class="row"><button class="btn" data-a="closeM">Close</button></div>');
      return;
    }
    modal('<h2>Team task</h2>' + form(t) + '<p class="faint sm">Added by ' + esc(t.by || 'someone') + (t.created ? ' on ' + esc(fdue(t.created)) : '') + (t.status === 'done' ? ' · done ' + esc(fdue(t.doneOn)) + (t.doneBy ? ' by ' + esc(t.doneBy) : '') : '') + '</p>' +
      '<div class="row" style="margin-top:12px"><button class="btn acc" data-a="ttSave" data-v="' + t.id + '">Save</button>' +
      (t.status !== 'done' ? '<button class="btn" data-a="ttMove2" data-v="' + t.id + '">Mark done</button>' : '<button class="btn" data-a="ttReopen2" data-v="' + t.id + '">Reopen</button>') +
      '<span class="sp"></span><button class="btn" style="color:var(--red)" data-a="ttDel" data-v="' + t.id + '">Delete</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.ttSave = async function (id) {
    var t = find(id); if (!t) return;
    var title = (el('tt-title').value || '').trim(); if (!title) { toast('Give the task a name'); return; }
    var was = t.who, nf;
    try { nf = await pickFiles(); } catch (e) { toast('Upload failed: ' + (e.message || e)); return; }
    if (nf.length) t.files = (t.files || []).concat(nf);
    t.title = title; t.notes = (el('tt-notes').value || '').trim(); t.who = el('tt-who').value; t.due = el('tt-due').value || ''; t.pri = el('tt-pri').value; t.rep = el('tt-rep').value || undefined;
    save(); closeM(); render(); toast(t.who && t.who !== was ? 'Reassigned to ' + t.who : 'Saved');
  };
  ACT.ttMove2 = function (id) { closeM(); ACT.ttMove(id + '|done'); };
  ACT.ttReopen2 = function (id) { closeM(); ACT.ttMove(id + '|todo'); };
  ACT.ttDel = function (id) {
    var t = find(id); if (!t) return;
    modal('<h2>Delete this team task?</h2><p class="sm"><b>' + esc(t.title) + '</b> will be removed for everyone. This cannot be undone.</p><div class="row"><button class="btn" style="background:var(--red);color:#fff;border-color:var(--red)" data-a="ttDel2" data-v="' + id + '">Delete</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.ttDel2 = function (id) { DB.ttasks = list().filter(function (t) { return t.id !== id; }); save(); closeM(); render(); toast('Team task deleted'); };

  // Sidebar count of my open team tasks on the Tasks entry would change the UI; the switch above shows the total instead.
  window.GXTeamTasks = { list: list, canEdit: canEdit, people: people };
})();
