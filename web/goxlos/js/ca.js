/* CA section (inside Accounts overview): a month-by-month batch for the Chartered Accountant, with a status, a
 * "CA checks" checklist and a downloadable CA pack (Excel report + every stored bill and payment proof, as one zip).
 * Data is DB.cabatches (org_items kind 'cabatch', one record per month, id = 'YYYY-MM'; the year-end list is id 'FY2026-27').
 * Permission is the Accounts overview page ('accdash'): view reads, edit changes. Loaded after app.js. */
(function () {
  'use strict';
  var STAT = ['Collecting', 'Ready', 'Sent to CA', 'Queries from CA', 'Filed'];
  var F = { m: null, tab: 'batch' };
  var list = function () { return DB.cabatches || (DB.cabatches = []); };
  var el = function (id) { return document.getElementById(id); };
  var find = function (id) { return list().filter(function (b) { return b.id === id; })[0]; };
  var X = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var money = function (n) { return inr(n || 0); };
  var mlabel = function (m) { var d = new Date(m + '-01T00:00:00'); return d.toLocaleString('en-IN', { month: 'long', year: 'numeric' }); };

  function canEdit() {
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {}).accdash === 'edit';
  }
  function months() {
    var out = [], d = new Date(TODAY_ISO + 'T00:00:00');
    for (var i = 0; i < 24; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0')); }
    return out;
  }
  function fy(m) { var y = +m.slice(0, 4), mo = +m.slice(5); var a = mo >= 4 ? y : y - 1; return 'FY' + a + '-' + String(a + 1).slice(2); }
  function nextMonthDay(m, day) { var y = +m.slice(0, 4), mo = +m.slice(5); if (mo === 12) { y++; mo = 1; } else mo++; return y + '-' + String(mo).padStart(2, '0') + '-' + String(day).padStart(2, '0'); }
  function ensureB(id) { var b = find(id); if (!b) { b = { id: id, status: 'Collecting', checks: {}, queries: [], note: '' }; list().push(b); } return b; }

  // ---- what belongs to a month ----
  function data(m) {
    var inM = function (d) { return typeof d === 'string' && d.slice(0, 7) === m; };
    var sales = [], pays = [];
    DB.clients.forEach(function (c) {
      (c.invoices || []).forEach(function (i) {
        var s = invStatus(c, i), q = inv(i);
        if (!['Scheduled', 'Draft'].includes(s) && inM(i.date)) sales.push({ c: c, i: i, q: q, s: s });
        if (i.paid > 0 && inM(i.paidOn)) pays.push({ c: c, i: i, q: q });
      });
    });
    var exps = (DB.expenses || []).filter(function (e) { return inM(e.date); });
    var bills = BL().filter(function (b) { return inM((b.f && b.f.date) || b.added); });
    var out = sales.reduce(function (a, r) { return a + r.q.gst; }, 0);
    var inp = exps.reduce(function (a, e) { return a + (+e.gst || 0); }, 0);
    return { sales: sales, pays: pays, exps: exps, bills: bills, out: out, inp: inp,
      sold: sales.reduce(function (a, r) { return a + r.q.total; }, 0), rec: pays.reduce(function (a, r) { return a + r.i.paid; }, 0),
      spent: exps.reduce(function (a, e) { return a + (+e.amt || 0); }, 0) };
  }

  // ---- checklists ----
  function monthItems(m, d) {
    var withFile = d.bills.filter(function (b) { return b.path || BLOBS[b.id]; }).length;
    var expRec = d.exps.filter(function (e) { return e.receipt; }).length;
    return [
      ['Monthly GST and TDS dates', [
        ['gstr1', 'GSTR-1 (sales return) filed', 'Due ' + nextMonthDay(m, 11)],
        ['gstr3b', 'GSTR-3B (summary return and tax payment) filed', 'Due ' + nextMonthDay(m, 20)],
        ['tds', 'TDS deducted this month deposited', 'Due ' + nextMonthDay(m, 7)],
        ['tdsret', 'TDS return filed for the quarter (if this month ends a quarter)', 'Quarter-end months: Jun, Sep, Dec, Mar']]],
      ['Documents the CA needs', [
        ['d_sales', 'Sales invoices of the month', d.sales.length + ' invoice' + (d.sales.length === 1 ? '' : 's') + ' in the pack'],
        ['d_bills', 'Purchase bills and vendor invoices', withFile + ' of ' + d.bills.length + ' bills have a file'],
        ['d_vouch', 'Expense vouchers and receipts', expRec + ' of ' + d.exps.length + ' expenses have a receipt'],
        ['d_proof', 'Payment proofs for money received', d.pays.length + ' payment' + (d.pays.length === 1 ? '' : 's') + ' in the month'],
        ['d_bank', 'Bank statement of the month', 'Add it to the pack by hand or send separately'],
        ['d_sal', 'Salary sheet and payment details', 'Add it by hand']]]];
  }
  var YEAR = [
    ['Year-end and audit', [
      ['y_pl', 'Profit and loss account and balance sheet ready', ''],
      ['y_fa', 'Fixed asset register with depreciation worked out', 'Asset classes are tagged on expenses; the CA confirms the rates'],
      ['y_adv', 'Advance tax paid', 'Usual dates: 15 Jun, 15 Sep, 15 Dec, 15 Mar'],
      ['y_26as', 'Form 26AS / AIS matched with books', ''],
      ['y_gst9', 'GST annual return (GSTR-9) filed', ''],
      ['y_audit', 'Audit done, if applicable', ''],
      ['y_itr', 'Income tax return filed', ''],
      ['y_roc', 'ROC filings (AOC-4, MGT-7) done', 'For a private limited company']]]];

  function ticks(b, groups) { var n = 0, t = 0; groups.forEach(function (g) { g[1].forEach(function (x) { t++; if (b.checks[x[0]]) n++; }); }); return [n, t]; }

  // ---- page ----
  function page() {
    if (!F.m) F.m = months()[1] || months()[0];
    var m = F.m, b = find(m) || { id: m, status: 'Collecting', checks: {}, queries: [], note: '' }, d = data(m), ed = canEdit();
    var yb = find(fy(m)) || { id: fy(m), checks: {} };
    var mi = monthItems(m, d), mt = ticks(b, mi), yt = ticks(yb, YEAR);
    var dis = ed ? '' : ' disabled';
    var K = function (l, v, s) { return '<div class="card kpi"><small>' + l + '</small><b class="tnum">' + v + '</b><span>' + (s || '') + '</span></div>'; };
    var h = hd('CA section', 'Everything your Chartered Accountant needs for a month in one place: send it, track it, tick it off.',
      '<button class="btn" data-a="caBack">← Accounts overview</button>');
    h += '<div class="card" style="margin-bottom:14px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">' +
      '<label class="f" style="margin:0">Month<select id="ca-m" onchange="ACT.caMonth(this.value)">' + months().map(function (x) { return '<option value="' + x + '" ' + (x === m ? 'selected' : '') + '>' + mlabel(x) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f" style="margin:0">Status<select id="ca-s" onchange="ACT.caStatus(this.value)"' + dis + '>' + STAT.map(function (s) { return '<option ' + (s === b.status ? 'selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      (b.sentOn ? '<span class="faint sm">Sent to CA on ' + X(b.sentOn) + '</span>' : '') + '<div class="sp"></div>' +
      '<button class="btn pri" data-a="caPack" id="ca-pack">Download CA pack</button>' +
      (ed ? '<button class="btn" data-a="caSent">Mark as sent to CA</button>' : '') + '</div>';
    h += '<div class="grid g4" style="margin-bottom:14px">' + K('Sales invoiced', money(d.sold), d.sales.length + ' invoices, GST ' + money(d.out)) + K('Money received', money(d.rec), d.pays.length + ' payments') +
      K('Expenses', money(d.spent), d.exps.length + ' entries, GST paid ' + money(d.inp)) + K('GST to pay (estimate)', money(d.out - d.inp), 'Output ' + money(d.out) + ' minus input ' + money(d.inp)) + '</div>';
    h += '<div class="seg" style="margin-bottom:12px"><button class="' + (F.tab === 'batch' ? 'on' : '') + '" data-a="caTab" data-v="batch">Month batch</button>' +
      '<button class="' + (F.tab === 'checks' ? 'on' : '') + '" data-a="caTab" data-v="checks">CA checks (' + mt[0] + '/' + mt[1] + ')</button>' +
      '<button class="' + (F.tab === 'year' ? 'on' : '') + '" data-a="caTab" data-v="year">Year-end and audit (' + yt[0] + '/' + yt[1] + ')</button>' +
      '<button class="' + (F.tab === 'q' ? 'on' : '') + '" data-a="caTab" data-v="q">Queries from CA (' + (b.queries || []).filter(function (q) { return !q.done; }).length + ' open)</button></div>';
    if (F.tab === 'batch') h += batchTab(d);
    else if (F.tab === 'checks') h += checkTab(mi, b, ed, mlabel(m));
    else if (F.tab === 'year') h += checkTab(YEAR, yb, ed, 'Financial year ' + fy(m).slice(2) + ' (April to March)');
    else h += queryTab(b, ed);
    return h;
  }
  function tbl(title, head, rows) {
    return '<div class="card tw" style="margin-bottom:14px"><div style="padding:12px 14px;font-weight:600">' + title + '</div><table><thead><tr>' + head.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="faint">Nothing in this month.</td></tr>') + '</tbody></table></div>';
  }
  function batchTab(d) {
    var td = function (x) { return '<td>' + x + '</td>'; };
    return tbl('Sales invoices (' + d.sales.length + ')', ['No.', 'Client', 'For', 'Subtotal', 'GST', 'Total', 'Status'], d.sales.map(function (r) { return '<tr>' + td(X(r.i.id)) + td(X(r.c.name)) + td(X(r.i.ms)) + td(money(r.i.base)) + td(money(r.q.gst)) + td(money(r.q.total)) + td(X(r.s)) + '</tr>'; })) +
      tbl('Payments received (' + d.pays.length + ')', ['Date', 'Client', 'Invoice', 'Received', 'Reference'], d.pays.map(function (r) { return '<tr>' + td(X(r.i.paidOn)) + td(X(r.c.name)) + td(X(r.i.id)) + td(money(r.i.paid)) + td(X(r.i.ref || '')) + '</tr>'; })) +
      tbl('Expenses (' + d.exps.length + ')', ['Date', 'Category', 'Vendor', 'Amount', 'GST', 'Receipt', 'Status'], d.exps.map(function (e) { return '<tr>' + td(X(e.date)) + td(X(e.cat) + (e.dep ? '<div class="faint sm">' + X(e.dep) + '</div>' : '')) + td(X(e.vendor)) + td(money(e.amt)) + td(money(e.gst)) + td(e.receipt ? 'Yes' : 'No') + td(X(e.status)) + '</tr>'; })) +
      tbl('Bills and receipts (' + d.bills.length + ')', ['File', 'Type', 'Vendor', 'Amount', 'File stored'], d.bills.map(function (b) { return '<tr>' + td(X(b.name)) + td(X(b.type)) + td(X((b.f || {}).vendor || '')) + td(money((b.f || {}).amt)) + td(b.path || BLOBS[b.id] ? 'Yes' : '<span class="faint">No</span>') + '</tr>'; }));
  }
  function checkTab(groups, b, ed, title) {
    return '<div class="card" style="margin-bottom:14px"><div style="font-weight:600;margin-bottom:8px">' + X(title) + '</div>' + groups.map(function (g) {
      return '<div style="margin:10px 0 4px;color:var(--ink2);font-size:12px;text-transform:uppercase;letter-spacing:.04em">' + X(g[0]) + '</div>' + g[1].map(function (x) {
        return '<label style="display:flex;gap:10px;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--line)"><input type="checkbox" data-cachk="' + x[0] + '" ' + (b.checks[x[0]] ? 'checked' : '') + (ed ? '' : ' disabled') + '><span>' + X(x[1]) + (x[2] ? '<div class="faint sm">' + X(x[2]) + '</div>' : '') + '</span></label>';
      }).join('');
    }).join('') + '</div>';
  }
  function queryTab(b, ed) {
    var qs = b.queries || [];
    return '<div class="card" style="margin-bottom:14px">' + (ed ? '<div style="display:flex;gap:8px;margin-bottom:10px"><input id="ca-q" placeholder="A question or request from the CA" style="flex:1"><button class="btn pri" data-a="caQAdd">Add</button></div>' : '') +
      (qs.length ? qs.map(function (q) { return '<label style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)"><input type="checkbox" data-caq="' + q.id + '" ' + (q.done ? 'checked' : '') + (ed ? '' : ' disabled') + '><span style="' + (q.done ? 'text-decoration:line-through;color:var(--ink2)' : '') + '">' + X(q.text) + '<div class="faint sm">' + X(q.on) + '</div></span></label>'; }).join('') : '<div class="faint">No queries yet. Add what the CA asks so nothing is missed.</div>') +
      '<label class="f" style="margin-top:12px">Note for this month<textarea id="ca-n" rows="2"' + (ed ? '' : ' disabled') + '>' + X(b.note || '') + '</textarea></label></div>';
  }

  // ---- actions ----
  ACT.caOpen = function () { S.ca = true; render(); };
  ACT.caBack = function () { S.ca = false; render(); };
  ACT.caTab = function (v) { F.tab = v; render(); };
  ACT.caMonth = function (v) { F.m = v; render(); };
  ACT.caStatus = function (v) { if (!canEdit()) return; ensureB(F.m).status = v; save(); render(); };
  ACT.caSent = function () {
    if (!canEdit()) return;
    var b = ensureB(F.m); b.status = 'Sent to CA'; b.sentOn = TODAY_ISO; save(); render(); toast('Marked as sent to the CA on ' + TODAY_ISO);
  };
  ACT.caQAdd = function () {
    var t = (el('ca-q').value || '').trim(); if (!t || !canEdit()) return;
    var b = ensureB(F.m); b.queries.push({ id: 'Q' + Date.now().toString(36), text: t, on: TODAY_ISO, done: false });
    if (b.status === 'Sent to CA') b.status = 'Queries from CA'; save(); render();
  };
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.getAttribute || !S.ca || !canEdit()) return;
    var k = t.getAttribute('data-cachk'), q = t.getAttribute('data-caq');
    if (k) { var b = ensureB(F.tab === 'year' ? fy(F.m) : F.m); if (t.checked) b.checks[k] = true; else delete b.checks[k]; save(); render(); }
    else if (q) { var bb = ensureB(F.m); bb.queries.forEach(function (x) { if (x.id === q) x.done = t.checked; }); save(); render(); }
    else if (t.id === 'ca-n') { ensureB(F.m).note = t.value; save(); }
  });

  // ---- wire into Accounts overview ----
  var _acc = PG.accdash;
  PG.accdash = function () {
    if (S.ca) return page();
    var h = _acc();
    return h.replace('</div></div>', '</div><button class="btn pri" data-a="caOpen">CA section</button></div>');
  };

  var _go = window.go; if (typeof _go === 'function') window.go = function (p, o) { S.ca = false; return _go.call(this, p, o); };

  // ---- the CA pack: a zip with an Excel report and the stored files ----
  var CT = null;
  function crc(buf) {
    if (!CT) { CT = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CT[n] = c >>> 0; } }
    var x = 0xFFFFFFFF; for (var i = 0; i < buf.length; i++) x = CT[(x ^ buf[i]) & 255] ^ (x >>> 8); return (x ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) { // files: [{name, data:Uint8Array}] stored without compression
    var enc = new TextEncoder(), parts = [], cen = [], off = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name), c = crc(f.data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, c, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      var g = new DataView(new ArrayBuffer(46));
      g.setUint32(0, 0x02014b50, true); g.setUint16(4, 20, true); g.setUint16(6, 20, true); g.setUint16(8, 0x0800, true); g.setUint16(10, 0, true); g.setUint16(12, 0, true); g.setUint16(14, 0x21, true);
      g.setUint32(16, c, true); g.setUint32(20, f.data.length, true); g.setUint32(24, f.data.length, true); g.setUint16(28, nm.length, true); g.setUint32(42, off, true);
      cen.push(new Uint8Array(g.buffer), nm); off += 30 + nm.length + f.data.length;
    });
    var cl = cen.reduce(function (a, p) { return a + p.length; }, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cl, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(cen, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }
  function colName(i) { var s = ''; i++; while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  function sheetXml(rows) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="12" width="22" customWidth="1"/></cols><sheetData>' +
      rows.map(function (r, ri) {
        return '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
          var ref = colName(ci) + (ri + 1);
          if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>';
          return '<c r="' + ref + '" t="inlineStr"' + (ri === 0 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + X(v) + '</t></is></c>';
        }).join('') + '</row>';
      }).join('') + '</sheetData></worksheet>';
  }
  function xlsx(sheets) { // sheets: [[name, rows]]
    var enc = new TextEncoder(), u = function (s) { return enc.encode(s); };
    var f = [
      { name: '[Content_Types].xml', data: u('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>') },
      { name: '_rels/.rels', data: u('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: 'xl/workbook.xml', data: u('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map(function (s, i) { return '<sheet name="' + X(s[0]) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: u('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>') },
      { name: 'xl/styles.xml', data: u('<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>') }
    ];
    sheets.forEach(function (s, i) { f.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: u(sheetXml(s[1])) }); });
    return zip(f);
  }
  var safe = function (s) { return String(s || 'file').replace(/[^A-Za-z0-9._ -]+/g, '_').slice(0, 80); };
  async function fileBytes(b) {
    if (BLOBS[b.id]) return new Uint8Array(await BLOBS[b.id].arrayBuffer());
    if (b.path && window.GXFiles && GXFiles.url) { var u = await GXFiles.url(b.path); if (u) { var r = await fetch(u); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } }
    return null;
  }
  function buildSheets(m, d, b, yb) {
    var sales = [['Invoice no.', 'Client', 'For', 'Invoice date', 'Subtotal', 'GST', 'Total', 'Received so far', 'Status']].concat(d.sales.map(function (r) { return [r.i.id, r.c.name, r.i.ms, r.i.date || '', Math.round(r.i.base), Math.round(r.q.gst), Math.round(r.q.total), Math.round(r.i.paid || 0), r.s]; }));
    var pays = [['Date', 'Client', 'Invoice no.', 'Amount received', 'Reference']].concat(d.pays.map(function (r) { return [r.i.paidOn, r.c.name, r.i.id, Math.round(r.i.paid), r.i.ref || '']; }));
    var exps = [['Date', 'Group', 'Category', 'Asset class', 'Vendor', 'Description', 'Amount incl. GST', 'GST', 'Receipt', 'Status', 'Added by']].concat(d.exps.map(function (e) {
      var grp = ECGRP.filter(function (g) { return g[1].includes(e.cat); })[0];
      return [e.date, grp ? grp[0] : '', e.cat, e.dep || '', e.vendor || '', e.desc || '', Math.round(+e.amt || 0), Math.round(+e.gst || 0), e.receipt ? 'Yes' : 'No', e.status, e.by || ''];
    }));
    var bills = [['File', 'Type', 'Vendor', 'Bill date', 'Amount', 'GST', 'Category', 'Status', 'File in pack']].concat(d.bills.map(function (x) { var f = x.f || {}; return [x.name, x.type, f.vendor || '', f.date || x.added || '', Math.round(+f.amt || 0), Math.round(+f.gst || 0), f.cat || '', x.status, x.path || BLOBS[x.id] ? 'Yes' : 'No']; }));
    var gst = [['Item', 'Amount'], ['Output GST (on sales invoices)', Math.round(d.out)], ['Input GST (on expenses)', Math.round(d.inp)], ['Net GST payable (estimate)', Math.round(d.out - d.inp)], ['Note', 'An estimate from the app. The CA confirms eligibility of input credit.']];
    var chk = [['Group', 'Item', 'Done']];
    monthItems(m, d).concat(YEAR).forEach(function (g, gi) { var src = gi < 2 ? b : yb; g[1].forEach(function (x) { chk.push([g[0], x[1], src.checks[x[0]] ? 'Yes' : 'No']); }); });
    var sum = [['GoXL OS: CA pack', mlabel(m)], ['Status', b.status], ['Sales invoiced (incl. GST)', Math.round(d.sold)], ['Money received', Math.round(d.rec)], ['Expenses (incl. GST)', Math.round(d.spent)],
      ['Output GST', Math.round(d.out)], ['Input GST', Math.round(d.inp)], ['Net GST payable (estimate)', Math.round(d.out - d.inp)], ['Open queries from CA', (b.queries || []).filter(function (q) { return !q.done; }).length], ['Prepared on', TODAY_ISO]];
    return [['Summary', sum], ['Sales invoices', sales], ['Payments received', pays], ['Expenses', exps], ['Vendor bills', bills], ['GST', gst], ['Checklist', chk]];
  }
  ACT.caPack = async function () {
    var m = F.m, d = data(m), b = find(m) || { id: m, status: 'Collecting', checks: {}, queries: [] }, yb = find(fy(m)) || { checks: {} };
    var btn = el('ca-pack'); if (btn) { btn.disabled = true; btn.textContent = 'Preparing the pack…'; }
    try {
      var files = [{ name: 'CA report ' + m + '.xlsx', data: new Uint8Array(await xlsx(buildSheets(m, d, b, yb)).arrayBuffer()) }], missing = [], seen = {};
      for (var i = 0; i < d.bills.length; i++) {
        var x = d.bills[i], folder = x.type === BTYPES[2] ? 'Payment proofs' : x.type === BTYPES[1] ? 'Vendor bills' : 'Expense bills';
        var nm = folder + '/' + safe(x.id + ' ' + x.name); if (seen[nm]) continue; seen[nm] = 1;
        var by = null; try { by = await fileBytes(x); } catch (e) { by = null; }
        if (by) files.push({ name: nm, data: by }); else missing.push(x.id + ' ' + x.name);
      }
      if (missing.length) files.push({ name: 'Missing files.txt', data: new TextEncoder().encode('These entries have no stored file (add them by hand):\n' + missing.join('\n') + '\n') });
      var url = URL.createObjectURL(zip(files)), a = document.createElement('a');
      a.href = url; a.download = 'GoXL CA pack ' + m + '.zip'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('CA pack downloaded' + (missing.length ? ' (' + missing.length + ' entries had no file)' : '') + '. Send it to your CA, then press Mark as sent to CA.');
    } catch (e) { toast('The pack could not be made: ' + (e.message || e)); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Download CA pack'; } }
  };
  window.GXCA = { zip: zip, xlsx: xlsx, data: data };
})();
