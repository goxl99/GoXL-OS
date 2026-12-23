/* Team Hub: one page (Tasks > Team Hub) showing meetings and sessions with their owner, team tasks with their documents,
 * and a per-person view of who owns what. Read-only roll-up of data that already exists (client meetings, DB.ttasks),
 * so it needs no new table. Same access as the Tasks page. Loaded after teamtasks.js. */
(function () {
  'use strict';
  var F = { who: 'all' };
  var fd2 = function (iso) { if (!iso) return 'No date'; var d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
  var kb = function (n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1024)) + ' KB'; };
  var mDate = function (c, m) { return m.date || (function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(dayDate(c, m.day)); };

  function meetings() {
    var out = [];
    DB.clients.forEach(function (c) { c.meetings.forEach(function (m) { if (m.status === 'Scheduled' || m.status === 'Requested' || m.status === 'Awaiting transcript') out.push({ c: c, m: m, date: mDate(c, m) }); }); });
    return out.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  }
  function ttasks() { return (DB.ttasks || []); }

  function render() {
    var ps = GXTeamTasks.people(), who = F.who;
    var ms = meetings().filter(function (x) { return who === 'all' || x.m.by === who; });
    var ts = ttasks().filter(function (t) { return who === 'all' || t.who === who; });
    var open = ts.filter(function (t) { return t.status !== 'done'; });
    var docs = [];
    ts.forEach(function (t) { (t.files || []).forEach(function (f) { docs.push({ t: t, f: f }); }); });
    docs.sort(function (a, b) { return String(b.f.at || '').localeCompare(String(a.f.at || '')); });

    var sel = '<select class="inp" data-chg="thf" aria-label="Show for"><option value="all">Whole team</option>' +
      ps.map(function (p) { return '<option ' + (who === p ? 'selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select>';

    var mRows = ms.map(function (x) {
      return '<tr class="click" data-a="openMeeting" data-v="' + x.c.id + '|' + x.m.id + '"><td class="tnum">' + esc(fd2(x.date)) + ' ' + esc(x.m.time || '') + '</td><td><b>' + esc(x.m.title) + '</b></td><td>' + esc(x.c.name) + '</td><td>' + esc(x.m.by || '') + '</td><td>' + pill(x.m.status, x.m.status === 'Requested' ? 'a' : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">No upcoming meetings or sessions' + (who === 'all' ? '' : ' owned by ' + esc(who)) + '.</td></tr>';

    var tRows = open.sort(function (a, b) { return String(a.due || '9999').localeCompare(String(b.due || '9999')); }).map(function (t) {
      var od = t.due && t.due < TODAY_ISO;
      return '<tr class="click" data-a="ttOpen" data-v="' + t.id + '"><td><b>' + esc(t.title) + '</b></td><td>' + esc(t.who || 'Unassigned') + '</td><td class="' + (od ? 'od' : '') + '">' + esc(fd2(t.due)) + (od ? ' · overdue' : '') + '</td><td>' + esc(t.pri || 'Medium') + '</td><td>' + ((t.files || []).length ? '📎 ' + t.files.length : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">No open team tasks.</td></tr>';

    var dRows = docs.map(function (x) {
      return '<tr><td><a href="#" data-a="ttFile" data-v="' + esc(x.f.path || '') + '">' + esc(x.f.name) + '</a></td><td>' + esc(x.t.title) + '</td><td>' + esc(x.f.by || '') + '</td><td>' + esc(fd2(x.f.at)) + '</td><td class="faint">' + esc(kb(x.f.size)) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">No documents yet. Open a team task and attach a PDF, PPT or other file.</td></tr>';

    var people = ps.map(function (p) {
      var o = ttasks().filter(function (t) { return t.who === p && t.status !== 'done'; }).length;
      var od = ttasks().filter(function (t) { return t.who === p && t.status !== 'done' && t.due && t.due < TODAY_ISO; }).length;
      var mm = meetings().filter(function (x) { return x.m.by === p; }).length;
      return '<button class="sc ' + (who === p ? 'on' : '') + '" data-a="thWho" data-v="' + esc(p) + '">' + esc(p) + ' <b>' + o + '</b> task' + (o === 1 ? '' : 's') + (od ? ' · <span class="od">' + od + ' overdue</span>' : '') + ' · ' + mm + ' meeting' + (mm === 1 ? '' : 's') + '</button>';
    }).join('');

    return hd('Team Hub', 'Everything the team is working on in one place: meetings and sessions with their owner, team tasks, and the documents attached to them.', '') +
      (window.GXDaily ? GXDaily.render() : '') +
      '<div class="row" style="margin-bottom:12px">' + sel + '<button class="sc ' + (who === 'all' ? 'on' : '') + '" data-a="thWho" data-v="all">Whole team</button></div>' +
      '<div class="row th-people" style="margin-bottom:14px;flex-wrap:wrap">' + people + '</div>' +
      '<div class="card tw"><h3>Meetings and sessions <span class="faint sm">upcoming, with owner</span></h3><table><thead><tr><th>When</th><th>Meeting</th><th>Client</th><th>Owner</th><th>Status</th></tr></thead><tbody>' + mRows + '</tbody></table></div>' +
      '<div class="card tw" style="margin-top:14px"><h3>Open team tasks</h3><table><thead><tr><th>Task</th><th>Assigned to</th><th>Due</th><th>Priority</th><th>Docs</th></tr></thead><tbody>' + tRows + '</tbody></table></div>' +
      '<div class="card tw" style="margin-top:14px"><h3>Documents <span class="faint sm">uploaded to team tasks</span></h3><table><thead><tr><th>File</th><th>Task</th><th>Uploaded by</th><th>Date</th><th>Size</th></tr></thead><tbody>' + dRows + '</tbody></table></div>';
  }

  ACT.thWho = function (v) { F.who = v || 'all'; render_(); };
  var render_ = function () { window.render(); };
  document.addEventListener('change', function (e) {
    var t = e.target.closest && e.target.closest('[data-chg="thf"]'); if (!t) return;
    F.who = t.value; render_();
  });
  window.GXHub = { render: render };
})();
