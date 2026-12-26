/* Client board refinements. Loaded after app.js.
 *  1. Financial goal and "Achieved till date" on each client's board (and a column on the Clients list).
 *     Stored in the client record as c.fin = {goal, label, by, achieved, note, asOf, hist:[{d, a, n}]}.
 *  2. Launch to Growth: when a client moves from the Launch Command Center to the Growth Command Center, every unfinished
 *     launch task moves across as a Growth task (marked c.tasks[].carry so a later "Build project plan" keeps it).
 *     Moving back brings them home again. Nothing is deleted.
 *  3. "Build new project" is visible on the Clients list (header, and on every client that has no plan yet). */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var canEdit = function () {
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {}).clients === 'edit';
  };
  var money = function (n) { return inr(+n || 0); };
  var validDay = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); };
  var dayLabel = function (s) { return validDay(s) ? fdy(D0(s)) : ''; };

  /* ---------- 1. financial goal ---------- */
  function finCard(c) {
    var f = c.fin || {}, goal = +f.goal || 0, ach = +f.achieved || 0, ed = canEdit();
    var has = goal > 0 || ach > 0 || f.label || f.note;
    var head = '<div class="row" style="margin-bottom:8px"><h3 style="margin:0">Financial goal</h3><span class="sp"></span>' +
      (ed ? '<button class="btn sm" data-a="finEdit" data-v="' + c.id + '">' + (has ? 'Edit' : 'Add goal') + '</button>' : '') + '</div>';
    if (!has) {
      return '<div class="card" style="margin-bottom:14px">' + head +
        '<div class="faint sm">No financial goal yet. Add what the founder wants to reach, then keep "Achieved till date" up to date.</div></div>';
    }
    var p = goal > 0 ? Math.min(100, Math.round(ach / goal * 100)) : 0;
    var hist = (f.hist || []).slice(-3).reverse();
    return '<div class="card" style="margin-bottom:14px" id="fincard">' + head + '<div class="grid g3">' +
      '<div><div class="faint sm">Financial goal</div><b class="tnum" style="font-size:20px">' + (goal ? money(goal) : 'Not set') + '</b>' +
        '<div class="faint sm">' + [esc(f.label || ''), f.by ? 'by ' + esc(dayLabel(f.by) || f.by) : ''].filter(Boolean).join(' · ') + '</div></div>' +
      '<div><div class="faint sm">Achieved till date</div><b class="tnum" style="font-size:20px">' + money(ach) + '</b>' +
        '<div class="faint sm">' + [f.asOf ? 'as of ' + esc(dayLabel(f.asOf) || f.asOf) : '', esc(f.note || '')].filter(Boolean).join(' · ') + '</div></div>' +
      '<div><div class="faint sm">Progress to goal</div><b class="tnum" style="font-size:20px">' + (goal ? p + '%' : '–') + '</b>' +
        (goal ? bar(p) + (ach >= goal ? '<div style="margin-top:4px">' + pill('Goal reached', 'g') + '</div>' : '<div class="faint sm">' + money(goal - ach) + ' to go</div>') : '<div class="faint sm">Set a goal to see progress.</div>') + '</div>' +
      '</div>' +
      (hist.length ? '<div class="faint sm" style="margin-top:10px">Recent updates: ' + hist.map(function (h) {
        return esc(dayLabel(h.d) || h.d || '') + ' ' + money(h.a) + (h.n ? ' (' + esc(String(h.n).slice(0, 60)) + ')' : '');
      }).join(' · ') + '</div>' : '') + '</div>';
  }
  // put the card straight after the client's banner (before the first grid), or at the top if there is none
  function inject(html, card) {
    var i = html.indexOf('<div class="grid');
    return i < 0 ? card + html : html.slice(0, i) + card + html.slice(i);
  }
  var _ov = WT.overview;
  WT.overview = function (c) { return inject(_ov(c), finCard(c)); };

  ACT.finEdit = function (cid) {
    var c = C(cid), f = c.fin || {};
    modal('<h2>Financial goal · ' + esc(c.name) + '</h2>' +
      '<p class="sm muted">What the founder wants to reach, and what has been achieved so far. Update "Achieved till date" whenever you review progress; the last updates are kept.</p>' +
      '<div class="grid g2"><label class="f">Financial goal (₹)<input type="number" min="0" step="1000" id="fg-goal" value="' + (+f.goal || '') + '" placeholder="e.g. 10000000"></label>' +
      '<label class="f">Goal in words (optional)<input id="fg-label" value="' + esc(f.label || '') + '" placeholder="e.g. Annual revenue, or EBITDA"></label>' +
      '<label class="f">Target date (optional)<input type="date" id="fg-by" value="' + esc(validDay(f.by) ? f.by : '') + '"></label><span></span>' +
      '<label class="f">Achieved till date (₹)<input type="number" min="0" step="1000" id="fg-ach" value="' + (+f.achieved || '') + '" placeholder="e.g. 4000000"></label>' +
      '<label class="f">As of<input type="date" id="fg-asof" value="' + esc(validDay(f.asOf) ? f.asOf : TODAY_ISO) + '"></label></div>' +
      '<label class="f">Note on what was achieved (optional)<input id="fg-note" value="' + esc(f.note || '') + '" placeholder="e.g. 3 new distributors, Q3 closed at ₹40L"></label>' +
      '<div class="row"><button class="btn pri" data-a="finSave" data-v="' + cid + '">Save</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.finSave = function (cid) {
    var c = C(cid), prev = c.fin || {};
    var g = Number(el('fg-goal').value || 0), a = Number(el('fg-ach').value || 0), by = el('fg-by').value, asOf = el('fg-asof').value || TODAY_ISO;
    var label = el('fg-label').value.trim().slice(0, 80), note = el('fg-note').value.trim().slice(0, 200);
    if (!isFinite(g) || !isFinite(a) || g < 0 || a < 0) { toast('Enter amounts as numbers, zero or more'); return; }
    var hist = (prev.hist || []).slice();
    if (a !== (+prev.achieved || 0) || note !== String(prev.note || '')) hist.push({ d: asOf, a: a, n: note });
    c.fin = { goal: g, label: label, by: validDay(by) ? by : '', achieved: a, note: note, asOf: asOf, hist: hist.slice(-24) };
    logA(c, 'Financial goal updated: goal ' + (g ? money(g) : 'not set') + ', achieved till date ' + money(a) + '.');
    save(); closeM(); render(); toast('Financial goal saved');
  };

  /* ---------- 3. Build new project: Clients list and workspace ---------- */
  var needsPlan = function (c) { return !(c.stages || []).length && progType(c) !== 'launch'; };
  ACT.buildNew = function () { ACT.intake(); };

  PG.clients = function () {
    if (S.cid && C(S.cid)) return WS(C(S.cid));
    var right = canEdit() ? '<button class="btn pri" data-a="buildNew">Build new project</button>' : '';
    return hd('Clients', 'One workspace per client.', right) + '<div class="card tw"><table><thead><tr><th>Code</th><th>Client</th><th>Founder</th><th>Status</th><th>Progress</th><th>Health</th><th>Value (excl. GST)</th><th>Goal · achieved</th><th></th></tr></thead><tbody>' +
      DB.clients.map(function (c) {
        var f = c.fin || {}, goal = +f.goal || 0, ach = +f.achieved || 0, p = goal ? Math.min(100, Math.round(ach / goal * 100)) : 0;
        return '<tr class="click" data-a="openClient" data-v="' + c.id + '"><td class="faint">' + esc(c.code) + '</td><td><b>' + esc(c.name) + '</b><div class="faint sm">' + esc(c.city) + '</div></td><td>' + esc(c.founder) + '</td><td>' + pill(c.status, holdCol(c.status)) + '</td>' +
          '<td style="min-width:120px">' + uProg(c) + '%' + bar(uProg(c)) + '</td><td>' + ((c.stages || []).length || c.lcc ? pill(health(c), hcol(health(c))) : '–') + '</td>' +
          '<td class="tnum">' + (c.value ? inr(c.value) : '–') + '</td>' +
          '<td style="min-width:130px">' + (goal || ach ? '<span class="tnum">' + money(ach) + '</span><span class="faint sm"> of ' + (goal ? money(goal) : '–') + '</span>' + (goal ? bar(p) : '') : '<span class="faint">–</span>') + '</td>' +
          '<td>' + (needsPlan(c) && canEdit() ? '<button class="btn sm acc" data-a="intake" data-v="' + c.id + '">Build new project</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  };

  var _WS = WS;
  WS = function (c) {
    var h = _WS(c);
    if (needsPlan(c)) {
      h = h.replace('>Build project plan</button>', '>Build new project</button>');
      var marker = '<div class="card"><div class="empty"><b style="color:var(--g1)">No plan yet.</b>';
      if (h.indexOf(marker) >= 0) h = h.replace(marker, finCard(c) + marker);
    }
    return h;
  };

  /* ---------- 2. Launch to Growth: carry the unfinished work across ---------- */
  var openLaunch = function (c) {
    var out = [];
    if (c.lcc) c.lcc.boards.forEach(function (b) { b.tasks.forEach(function (t) { if (t.st !== 'Done' && !t.mv && !t.hold) out.push({ b: b, t: t }); }); });
    return out;
  };
  var movedTasks = function (c) {
    var out = [];
    if (c.lcc) c.lcc.boards.forEach(function (b) { b.tasks.forEach(function (t) { if (t.mv) out.push({ b: b, t: t }); }); });
    return out;
  };
  function carryToGrowth(c) {
    var n = 0; c.tasks = c.tasks || [];
    var start = validDay(c.start) ? c.start : TODAY_ISO;
    openLaunch(c).forEach(function (x) {
      var t = x.t, b = x.b, id = nextT(), cl = clientSide(c, t.o), r = ((c.lcc.raci || []).filter(function (q) { return q.role === t.o; })[0]) || {};
      var due = validDay(t.d) ? diff(D0(t.d), D0(start)) + 1 : curDay(c) + 7;
      var desc = [t.n || '', t.dv ? 'Deliverable: ' + t.dv : '', t.dep ? 'Depends on: ' + t.dep : '', 'Moved from the Launch plan: ' + b.n + ' (' + t.id + ').'].filter(Boolean).join('\n');
      c.tasks.push({
        id: id, title: t.t, stage: 1, deliv: '', owner: cl ? 'Client' : 'GoXL', who: cl ? (c.founder || 'Client') : (r.name || t.o || ME_NAME()), type: 'action',
        priority: { P0: 'High', P1: 'Medium', P2: 'Low' }[t.p] || 'Medium', due: due, status: u2g[l2u[t.st]] || 'week', evidence: '', answer: '',
        comments: [{ by: 'GoXL OS', d: TODAY_ISO, text: 'Moved from the Launch plan (' + t.id + ').' }], desc: desc, files: [], carry: b.k + '|' + t.id
      });
      t.mv = id; t.hold = 'stopped'; t.holdWhy = 'Moved to the Growth plan as ' + id; n++;
    });
    return n;
  }
  function returnToLaunch(c) {
    var n = 0;
    movedTasks(c).forEach(function (x) {
      var t = x.t, g = (c.tasks || []).filter(function (q) { return q.id === t.mv; })[0];
      if (!g) return;                                   // the Growth copy is gone (plan rebuilt): leave the launch task as it is
      if (g.status === 'done') t.st = 'Done'; else { t.st = u2l[g2u[g.status]] || t.st; c.tasks = c.tasks.filter(function (q) { return q !== g; }); }
      delete t.mv; delete t.hold; delete t.holdWhy; n++;
    });
    return n;
  }
  var plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };

  ACT.setProg = function (cid, v) {
    var c = C(cid); if (progType(c) === v) return;
    var up = v === 'growth' ? openLaunch(c).length : 0, back = v === 'launch' ? movedTasks(c).length : 0;
    modal('<h2>Switch to the ' + PROG[v][0] + '?</h2><p class="sm">' + PROG[v][1] + '.</p>' +
      '<p class="sm muted">Nothing is deleted. The other program\'s data stays saved and comes back if you switch again.' + (v === 'launch' && !c.lcc ? ' A blank launch template with eight department boards will be created.' : '') + '</p>' +
      (up ? '<p class="sm"><b>' + plural(up, 'unfinished launch task') + '</b> will move into the Growth plan as tasks, with the same owner, due date and priority and the deliverable noted. They stay on the Launch plan, marked as moved.</p>' : '') +
      (back ? '<p class="sm"><b>' + plural(back, 'task') + '</b> that moved to Growth will come back to their Launch boards (finished ones stay done).</p>' : '') +
      '<div class="row"><button class="btn pri" data-a="setProg2" data-v="' + cid + '|' + v + '">Switch</button><button class="btn" data-a="closeM" onclick="render()">Cancel</button></div>');
  };
  ACT.setProg2 = function (v) {
    var a = v.split('|'), c = C(a[0]), p = a[1], up = 0, back = 0;
    if (p === 'growth') up = carryToGrowth(c);
    if (p === 'launch' && c.lcc) back = returnToLaunch(c);
    c.program = p; if (p === 'launch' && !c.lcc) c.lcc = blankLCC();
    S.tab = up && !(c.stages || []).length ? 'tasks' : 'overview';
    logA(c, 'Program set to ' + PROG[p][0] + '.' + (up ? ' ' + plural(up, 'unfinished launch task') + ' moved to the Growth plan.' : '') + (back ? ' ' + plural(back, 'task') + ' came back to the Launch plan.' : ''));
    save(); closeM(); render();
    if (up) toast(plural(up, 'unfinished task') + ' moved to the Growth plan'); else if (back) toast(plural(back, 'task') + ' came back to the Launch plan');
  };
})();
