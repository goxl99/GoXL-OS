/* "Vision, mission and monthly goals": a card at the top of each client's Overview. GoXL works with targets: a target
 * for the month, a plan to reach it, and weekly activities that carry the plan. Stored in the client record:
 *   c.vision, c.mission                      free text
 *   c.monthlyTarget = {metric, amount}       the standing monthly target, used to pre-fill each new month
 *   c.mgoals = [{id, month:'YYYY-MM', metric, unit, target, achieved, status, plan, weekly:[{id, w, t, done}]}]
 * Loaded after app.js and journey.js. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var readOnly = function () { return !!(window.GX_ME && GX_ME.isClient); };
  var canEdit = function () {
    if (readOnly()) return false;
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {}).clients === 'edit';
  };
  var inr = function (n) { return '₹' + (+n || 0).toLocaleString('en-IN'); };
  var money = function (g, n) { return g.unit === 'INR' || !g.unit ? inr(n) : (+n || 0).toLocaleString('en-IN') + ' ' + g.unit; };
  var monthLabel = function (m) {
    var x = /^(\d{4})-(\d{2})$/.exec(m || ''); if (!x) return m || '';
    return new Date(+x[1], +x[2] - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  };
  var thisMonth = function () { return TODAY_ISO.slice(0, 7); };
  var nextMonth = function (m) {
    var x = /^(\d{4})-(\d{2})$/.exec(m); var y = +x[1], mo = +x[2] + 1; if (mo > 12) { mo = 1; y++; }
    return y + '-' + (mo < 10 ? '0' : '') + mo;
  };
  var pct = function (g) { return g.target > 0 ? Math.max(0, Math.min(100, Math.round((+g.achieved || 0) / g.target * 100))) : 0; };
  var goals = function (c) { return (c.mgoals || []).slice().sort(function (a, b) { return a.month < b.month ? 1 : a.month > b.month ? -1 : 0; }); };
  var find = function (c, id) { return (c.mgoals || []).filter(function (g) { return g.id === id; })[0]; };
  var attr = function (s) { return esc(s).replace(/\|/g, '&#124;'); };

  function goalCard(c, g, ed) {
    var p = pct(g), cur = g.month === thisMonth();
    var wk = g.weekly || [], done = wk.filter(function (w) { return w.done; }).length;
    return '<div class="card" style="margin:10px 0 0;background:#fafbfa">' +
      '<div class="row"><b>' + esc(monthLabel(g.month)) + '</b>' + (cur ? pill('This month', 'g') : '') + '<span class="sp"></span>' +
      '<span class="sm">' + esc(g.metric || 'Goal') + ': <b>' + money(g, g.achieved) + '</b> of <b>' + money(g, g.target) + '</b> · ' + p + '%</span>' +
      (ed ? '<button class="btn sm ghost" data-a="glDel" data-v="' + c.id + '|' + g.id + '" aria-label="Remove month">✕</button>' : '') + '</div>' +
      bar(p) +
      (ed ? '<div class="grid g3" style="margin-top:8px">' +
        '<label class="f">Target<input type="number" min="0" data-chg="gl" data-v="' + c.id + '|' + g.id + '|target" value="' + (+g.target || 0) + '"></label>' +
        '<label class="f">Achieved till date<input type="number" min="0" data-chg="gl" data-v="' + c.id + '|' + g.id + '|achieved" value="' + (+g.achieved || 0) + '"></label>' +
        '<label class="f">Goal<input data-chg="gl" data-v="' + c.id + '|' + g.id + '|metric" value="' + attr(g.metric) + '"></label></div>' +
        '<label class="f" style="margin-top:6px">Plan to reach it<textarea rows="2" data-chg="gl" data-v="' + c.id + '|' + g.id + '|plan" placeholder="How we will reach this target this month">' + esc(g.plan || '') + '</textarea></label>'
        : (g.plan ? '<p class="sm" style="margin:8px 0 0"><b>Plan:</b> ' + esc(g.plan) + '</p>' : '')) +
      '<div class="row" style="margin-top:8px"><b class="sm">Weekly activities</b>' + (wk.length ? pill(done + ' of ' + wk.length + ' done') : '') + '<span class="sp"></span>' +
      (ed ? '<button class="btn sm" data-a="glAct" data-v="' + c.id + '|' + g.id + '">+ Add activity</button>' : '') + '</div>' +
      (wk.length ? wk.map(function (w) {
        return '<div class="tk" style="align-items:center"><input type="checkbox" ' + (w.done ? 'checked ' : '') + (ed ? '' : 'disabled ') + 'data-chg="glw" data-v="' + c.id + '|' + g.id + '|' + w.id + '">' +
          '<div style="flex:1"><span class="faint sm">' + esc(w.w || '') + '</span> ' + '<span style="' + (w.done ? 'text-decoration:line-through;color:#8a948f' : '') + '">' + esc(w.t) + '</span></div>' +
          (ed ? '<button class="btn sm ghost" data-a="glActDel" data-v="' + c.id + '|' + g.id + '|' + w.id + '" aria-label="Remove activity">✕</button>' : '') + '</div>';
      }).join('') : '<div class="faint sm">No weekly activities yet. Add what we will do each week to reach the target.</div>') + '</div>';
  }

  function card(c) {
    var ed = canEdit(), G = goals(c), mt = c.monthlyTarget;
    return '<div class="card" style="margin-bottom:14px"><div class="row" style="margin-bottom:6px"><h3 style="margin:0">Vision, mission and monthly goals</h3><span class="sp"></span>' +
      (mt && mt.amount ? pill('Standing target: ' + (mt.metric || 'Goal') + ' ' + inr(mt.amount) + ' a month', 'g') : '') +
      (ed ? '<button class="btn sm" data-a="glAdd" data-v="' + c.id + '">+ Add month</button>' : '') + '</div>' +
      (ed ? '<div class="grid g2"><label class="f">Vision<textarea rows="2" data-chg="gl" data-v="' + c.id + '||vision" placeholder="Where this business is headed">' + esc(c.vision || '') + '</textarea></label>' +
        '<label class="f">Mission<textarea rows="2" data-chg="gl" data-v="' + c.id + '||mission" placeholder="What this business does, for whom, and how">' + esc(c.mission || '') + '</textarea></label></div>'
        : '<div class="grid g2"><div><div class="faint sm">Vision</div><div>' + (c.vision ? esc(c.vision) : '<span class="faint">Not set</span>') + '</div></div>' +
          '<div><div class="faint sm">Mission</div><div>' + (c.mission ? esc(c.mission) : '<span class="faint">Not set</span>') + '</div></div></div>') +
      (G.length ? G.map(function (g) { return goalCard(c, g, ed); }).join('') : '<div class="faint sm" style="margin-top:8px">No monthly goal yet. Add the target for this month, the plan, and the weekly activities.</div>') + '</div>';
  }

  var _o = WT.overview;
  WT.overview = function (c) { return card(c) + _o(c); };

  ACT.glAdd = function (cid) {
    var c = C(cid), G = goals(c), last = G[0];
    var m = last ? nextMonth(last.month) : thisMonth(), mt = c.monthlyTarget || {};
    if (!last || m < thisMonth()) m = thisMonth();
    if (G.some(function (g) { return g.month === m; })) m = nextMonth(G[0].month);
    (c.mgoals = c.mgoals || []).push({
      id: 'MG-' + m, month: m, metric: mt.metric || 'Revenue', unit: 'INR', target: +mt.amount || 0,
      achieved: 0, status: 'Active', plan: '', weekly: []
    });
    logA(c, 'Monthly goal added for ' + monthLabel(m) + '.'); save(); render();
  };
  ACT.glDel = function (v) {
    var a = v.split('|'), c = C(a[0]); var g = find(c, a[1]); if (!g) return;
    modal('<h2>Remove ' + esc(monthLabel(g.month)) + '?</h2><p class="sm">This removes the target, the plan and its weekly activities for that month.</p>' +
      '<div class="row"><button class="btn pri" data-a="glDelOk" data-v="' + v + '">Remove</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.glDelOk = function (v) {
    var a = v.split('|'), c = C(a[0]); c.mgoals = (c.mgoals || []).filter(function (g) { return g.id !== a[1]; });
    logA(c, 'Monthly goal removed.'); save(); closeM(); render();
  };
  ACT.glAct = function (v) {
    modal('<h2>Add a weekly activity</h2><label class="f">Week<input id="gl-w" placeholder="e.g. Week 1 (1-7 Dec)"></label>' +
      '<label class="f">Activity<input id="gl-t" placeholder="e.g. Launch the festive bundle offer on Instagram"></label>' +
      '<div class="row"><button class="btn pri" data-a="glActSave" data-v="' + v + '">Save</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.glActSave = function (v) {
    var a = v.split('|'), c = C(a[0]), g = find(c, a[1]), t = el('gl-t').value.trim();
    if (!g) return; if (!t) { toast('Write the activity'); return; }
    (g.weekly = g.weekly || []).push({ id: 'W-' + Date.now().toString(36).toUpperCase(), w: el('gl-w').value.trim(), t: t, done: false });
    save(); closeM(); render();
  };
  ACT.glActDel = function (v) {
    var a = v.split('|'), c = C(a[0]), g = find(c, a[1]); if (!g) return;
    g.weekly = (g.weekly || []).filter(function (w) { return w.id !== a[2]; }); save(); render();
  };

  document.addEventListener('change', function (e) {
    var t = e.target.closest('[data-chg="gl"],[data-chg="glw"]'); if (!t || !canEdit()) return;
    var p = t.dataset.v.split('|'), c = C(p[0]); if (!c) return;
    if (t.dataset.chg === 'glw') {
      var g = find(c, p[1]), w = g && (g.weekly || []).filter(function (x) { return x.id === p[2]; })[0];
      if (w) { w.done = t.checked; save(); render(); }
      return;
    }
    if (!p[1]) { c[p[2]] = t.value.trim(); save(); toast('Saved'); return; }
    var goal = find(c, p[1]); if (!goal) return;
    goal[p[2]] = (p[2] === 'target' || p[2] === 'achieved') ? Math.max(0, +t.value || 0) : t.value;
    save(); render();
  });
})();
