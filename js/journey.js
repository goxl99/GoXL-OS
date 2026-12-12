/* "Journey so far": a dated list of milestones on each client's Overview, for the work done with the client before
 * GoXL OS and everything from now on. Stored in the client record as c.journey = [{id, d, t, st}] where d is
 * YYYY-MM-DD, YYYY-MM or empty (date not recorded) and st is done | next | stuck. Loaded after app.js. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var ST = { done: ['Done', 'g'], next: ['Coming up', ''], stuck: ['Stuck', 'a'] };
  var canEdit = function () {
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {}).clients === 'edit';
  };
  var label = function (d) {
    if (!d) return 'Date not recorded';
    var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(d); if (!m) return d;
    var dt = new Date(+m[1], +m[2] - 1, +(m[3] || 1));
    return m[3] ? fdy(dt) : dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  };
  var key = function (j) { return j.d ? j.d + (j.d.length === 7 ? '-00' : '') : '9999'; };
  var sorted = function (c) { return (c.journey || []).slice().sort(function (a, b) { return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0; }); };

  function card(c) {
    var L = sorted(c), ed = canEdit();
    return '<div class="card" style="margin-bottom:14px"><div class="row" style="margin-bottom:6px"><h3 style="margin:0">Journey so far</h3><span class="sp"></span>' + (ed ? '<button class="btn sm" data-a="jnAdd" data-v="' + c.id + '">+ Add milestone</button>' : '') + '</div>' +
      (L.length ? L.map(function (j) {
        var s = ST[j.st] || ST.done;
        return '<div class="tk" style="align-items:flex-start"><span class="ic">' + (j.st === 'done' ? '✔' : j.st === 'stuck' ? '!' : '○') + '</span><div style="flex:1"><div class="faint sm">' + esc(label(j.d)) + '</div><div>' + esc(j.t) + '</div></div>' + pill(s[0], s[1]) +
          (ed ? '<button class="btn sm ghost" data-a="jnDel" data-v="' + c.id + '|' + j.id + '" aria-label="Remove milestone">✕</button>' : '') + '</div>';
      }).join('') : '<div class="faint sm">No milestones yet. Add what happened before GoXL OS and what is coming next.</div>') + '</div>';
  }
  var _o = WT.overview;
  WT.overview = function (c) { return card(c) + _o(c); };

  ACT.jnAdd = function (cid) {
    modal('<h2>Add a milestone</h2><label class="f">Date (optional)<input id="jn-d" placeholder="YYYY-MM-DD, or YYYY-MM if you only know the month"></label>' +
      '<label class="f">What happened<input id="jn-t" placeholder="e.g. Factory launched"></label>' +
      '<label class="f">Status<select id="jn-s"><option value="done">Done</option><option value="next">Coming up</option><option value="stuck">Stuck</option></select></label>' +
      '<div class="row"><button class="btn pri" data-a="jnSave" data-v="' + cid + '">Save</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.jnSave = function (cid) {
    var c = C(cid), d = el('jn-d').value.trim(), t = el('jn-t').value.trim();
    if (!t) { toast('Write what happened'); return; }
    if (d && !/^\d{4}-\d{2}(-\d{2})?$/.test(d)) { toast('Use YYYY-MM-DD or YYYY-MM for the date'); return; }
    (c.journey = c.journey || []).push({ id: 'J-' + Date.now().toString(36).toUpperCase(), d: d, t: t, st: el('jn-s').value });
    logA(c, 'Milestone added: ' + t); save(); closeM(); render();
  };
  ACT.jnDel = function (v) {
    var a = v.split('|'), c = C(a[0]); c.journey = (c.journey || []).filter(function (j) { return j.id !== a[1]; }); save(); render();
  };
})();
