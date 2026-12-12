/* Undo for money entries: invoices, payments, expenses and vendor bills.
 * Each finance action is wrapped. It records which records the action changed (before and after) and
 * Undo puts only those records back, so it never overwrites other people's work. A record that someone has
 * changed since is left alone and reported. Entries live in this browser session (30 kept).
 * Loaded after app.js and the other modules (uses ACT, PG, WT, DB, C, BLOBS, esc, pill, modal, closeM, save, render, toast, logA). */
(function () {
  'use strict';
  var STACK = [], MAX = 30;
  var LABEL = { issueInv: 'Invoice issued', payInv: 'Payment recorded', addPay: 'Payment milestone added', savePay: 'Payment plan saved', bSave: 'Invoice saved', invDocUp: 'Document added to an invoice', apExp: 'Expense approved', saveExp: 'Expense or bill added', billSave: 'Bill saved', billDel: 'Bill deleted', billUp: 'Bill uploaded', savePastInv: 'Past invoice added', payEdit: 'Payment corrected', payClear: 'Payment cleared' };
  var bills = function () { return DB.bills || (DB.bills = []); };
  var exps = function () { return DB.expenses || (DB.expenses = []); };

  function snap() {
    var o = { inv: {}, exp: {}, bill: {} };
    (DB.clients || []).forEach(function (c) { (c.invoices || []).forEach(function (i) { o.inv[c.id + '|' + i.id] = JSON.stringify(i); }); });
    exps().forEach(function (e) { o.exp[e.id] = JSON.stringify(e); });
    bills().forEach(function (b) { o.bill[b.id] = JSON.stringify(b); });
    return o;
  }
  function diff(a, b) {
    var out = [];
    ['inv', 'exp', 'bill'].forEach(function (k) {
      var ids = {}; Object.keys(a[k]).concat(Object.keys(b[k])).forEach(function (i) { ids[i] = 1; });
      Object.keys(ids).forEach(function (id) { if (a[k][id] !== b[k][id]) out.push({ k: k, id: id, before: a[k][id], after: b[k][id] }); });
    });
    return out;
  }
  function record(name, before) {
    var ch = diff(before, snap());
    if (!ch.length) return;
    var blobs = {};
    ch.forEach(function (c) { if (c.k === 'bill' && c.after === undefined && BLOBS[c.id]) blobs[c.id] = BLOBS[c.id]; });
    STACK.push({ n: name, label: LABEL[name] || name, at: new Date().toTimeString().slice(0, 5), changes: ch, blobs: blobs });
    if (STACK.length > MAX) STACK.shift();
    syncBar();
  }
  function wrap(name) {
    var o = ACT[name]; if (typeof o !== 'function' || o.__undo) return;
    var w = function () {
      var b = snap(), r = o.apply(this, arguments);
      if (r && typeof r.then === 'function') return r.then(function (v) { record(name, b); return v; });
      record(name, b); return r;
    };
    w.__undo = 1; ACT[name] = w;
  }
  Object.keys(LABEL).forEach(wrap);

  function describe(e) {
    var n = e.changes.length;
    return e.label + (n > 1 ? ' (' + n + ' records)' : '');
  }

  function revert(e) {
    var done = 0, skipped = 0, touched = {};
    e.changes.forEach(function (ch) {
      var cur;
      if (ch.k === 'inv') {
        var p = ch.id.split('|'), c = C(p[0]); if (!c) { skipped++; return; }
        var idx = (c.invoices || []).findIndex(function (i) { return i.id === p[1]; });
        cur = idx >= 0 ? JSON.stringify(c.invoices[idx]) : undefined;
        if (cur !== ch.after) { skipped++; return; }
        if (ch.before === undefined) c.invoices.splice(idx, 1);
        else if (idx >= 0) c.invoices[idx] = JSON.parse(ch.before); else c.invoices.push(JSON.parse(ch.before));
        touched[c.id] = c; done++;
      } else {
        var L = ch.k === 'exp' ? exps() : bills(), j = L.findIndex(function (x) { return x.id === ch.id; });
        cur = j >= 0 ? JSON.stringify(L[j]) : undefined;
        if (cur !== ch.after) { skipped++; return; }
        if (ch.before === undefined) L.splice(j, 1);
        else if (j >= 0) L[j] = JSON.parse(ch.before); else L.unshift(JSON.parse(ch.before));
        if (ch.k === 'bill' && e.blobs && e.blobs[ch.id]) BLOBS[ch.id] = e.blobs[ch.id];
        done++;
      }
    });
    Object.keys(touched).forEach(function (id) { logA(touched[id], 'Undone: ' + e.label + '.'); });
    return { done: done, skipped: skipped };
  }

  function undoEntry(i) {
    var e = STACK[i]; if (!e) return;
    var r = revert(e);
    STACK.splice(i, 1);
    save(); closeM(); render();
    toast(r.done ? 'Undone: ' + e.label + (r.skipped ? '. ' + r.skipped + ' record(s) were changed by someone else since, so they were left as they are.' : '.') + (e.n === 'issueInv' ? ' Any email already sent is not recalled.' : '') : 'Nothing was undone: the records have been changed since.');
  }
  ACT.undoLast = function () { undoEntry(STACK.length - 1); };
  ACT.undoOne = function (v) { undoEntry(+v); };
  ACT.undoList = function () {
    modal('<h2>Recent changes you can undo</h2><p class="muted sm">Only changes made in this session. Undo puts back just the records that change touched. Emails already sent are not recalled.</p>' +
      (STACK.length ? '<div class="tw"><table><tbody>' + STACK.map(function (e, i) { return '<tr><td>' + esc(e.at) + '</td><td>' + esc(describe(e)) + '</td><td><button class="btn sm" data-a="undoOne" data-v="' + i + '">Undo</button></td></tr>'; }).reverse().join('') + '</tbody></table></div>' : '<p class="faint">Nothing to undo yet.</p>') +
      '<div class="row" style="margin-top:12px"><button class="btn" data-a="closeM">Close</button></div>');
  };

  function bar() {
    if (!STACK.length) return '<div id="undobar"></div>';
    var e = STACK[STACK.length - 1];
    return '<div id="undobar" class="card" style="margin-bottom:12px;padding:8px 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap"><span class="sm">Last change: <b>' + esc(describe(e)) + '</b> at ' + esc(e.at) + '</span><span class="sp" style="flex:1"></span>' +
      '<button class="btn sm" data-a="undoLast">↶ Undo</button>' + (STACK.length > 1 ? '<button class="btn sm ghost" data-a="undoList">Recent changes (' + STACK.length + ')</button>' : '') + '</div>';
  }
  function syncBar() { var b = document.getElementById('undobar'); if (b) b.outerHTML = bar(); }

  ['invoices', 'expenses', 'payments', 'accdash', 'bills'].forEach(function (k) {
    var o = PG[k]; if (typeof o !== 'function') return;
    PG[k] = function () { return bar() + o.apply(this, arguments); };
  });
  var oi = WT.invoices; if (typeof oi === 'function') WT.invoices = function (c) { return bar() + oi.apply(this, arguments); };

  window.GXUndo = { stack: function () { return STACK; } };
})();
