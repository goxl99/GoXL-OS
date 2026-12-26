/* "Add past invoice": record an invoice that was issued before GoXL OS (or outside it), with its payment and file.
 * Stored like any other invoice (client.invoices), flagged past:true, so totals, outstanding and GST include it.
 * Loaded after app.js (uses ACT, PG, WT, DB, C, esc, inr, modal, closeM, save, render, toast, logA, nextInvId, addISO, TODAY_ISO, GXFiles). */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var val = function (id) { var e = el(id); return e ? e.value : ''; };
  var okDate = function (s) { return /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z')) && +s.slice(0, 4) >= 2000; };
  var total = function (base, rate) { return Math.round(base * (1 + rate / 100) * 100) / 100; };

  ACT.pastInv = function (cid) {
    var cs = DB.clients; if (!cs.length) { toast('Add a client first, then you can record its past invoices'); return; }
    var sel = (cid && C(cid)) ? cid : (S.icl && S.icl !== 'all' && C(S.icl) ? S.icl : cs[0].id);
    modal('<h2>Add a past invoice</h2><p class="muted sm">For an invoice you already issued before, or outside GoXL OS. Nothing is emailed to the client. It counts in billed, received and outstanding.</p>' +
      '<div class="grid g2"><label class="f">Client<select id="pi-c">' + cs.map(function (c) { return '<option value="' + c.id + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Old invoice number (optional)<input id="pi-no" placeholder="e.g. GXL/25-26/014"></label>' +
      '<label class="f">What it was for<input id="pi-ms" placeholder="e.g. Advance, workshop fee"></label>' +
      '<label class="f">Amount before GST (₹)<input id="pi-base" type="number" min="0" oninput="ACT.piTot()"></label>' +
      '<label class="f">GST rate<select id="pi-rate" onchange="ACT.piTot()">' + [18, 12, 5, 0].map(function (r) { return '<option value="' + r + '">' + r + '%</option>'; }).join('') + '</select></label>' +
      '<label class="f">Supply<select id="pi-ig"><option value="0">Within Gujarat: CGST + SGST</option><option value="1">Other state: IGST</option></select></label>' +
      '<label class="f">Invoice date<input id="pi-date" type="date" max="' + TODAY_ISO + '"></label>' +
      '<label class="f">Due date (optional)<input id="pi-due" type="date"></label></div>' +
      '<div id="pi-t" class="card sm" style="background:#F4FBF7;margin:6px 0 10px">Total with GST: <b>₹0</b></div>' +
      '<h4 style="margin:6px 0">Payment received</h4><div class="grid g3"><label class="f">Amount received (₹, incl. GST)<input id="pi-paid" type="number" min="0" value="0"></label>' +
      '<label class="f">Received on<input id="pi-pon" type="date" max="' + TODAY_ISO + '"></label><label class="f">Payment reference<input id="pi-ref" placeholder="UTR or cheque no."></label></div>' +
      '<label class="row" style="cursor:pointer;margin-bottom:8px"><input type="checkbox" id="pi-full" onchange="ACT.piFull()"> <span class="sm">Paid in full on the invoice date</span></label>' +
      '<label class="f">Attach the old invoice (optional, PDF, photo or any file)<input type="file" id="pi-f"></label>' +
      '<div class="row"><button class="btn pri" data-a="savePastInv">Add invoice</button><button class="btn" data-a="closeM">Cancel</button></div>', true);
  };
  ACT.piTot = function () { var t = el('pi-t'); if (t) t.innerHTML = 'Total with GST: <b>' + inr(total(+val('pi-base') || 0, +val('pi-rate'))) + '</b>'; };
  ACT.piFull = function () {
    var on = el('pi-full').checked, t = total(+val('pi-base') || 0, +val('pi-rate'));
    el('pi-paid').value = on ? t : 0; if (on && !val('pi-pon')) el('pi-pon').value = val('pi-date');
  };

  ACT.savePastInv = async function () {
    var c = C(val('pi-c')), ms = val('pi-ms').trim(), base = Math.round((+val('pi-base') || 0) * 100) / 100, rate = +val('pi-rate'), date = val('pi-date'), due = val('pi-due');
    if (!c) { toast('Choose the client'); return; }
    if (!ms) { toast('Say what the invoice was for'); return; }
    if (!(base > 0)) { toast('Enter the amount before GST'); return; }
    if (!okDate(date)) { toast('Enter the invoice date'); return; }
    if (date > TODAY_ISO) { toast('A past invoice cannot be dated in the future'); return; }
    if (due && !okDate(due)) { toast('The due date is not valid'); return; }
    var tot = total(base, rate), paid = Math.round((+val('pi-paid') || 0) * 100) / 100, pon = val('pi-pon') || (paid > 0 ? date : '');
    if (paid < 0 || paid > tot + 0.5) { toast('The amount received cannot be more than the invoice total (' + inr(tot) + ')'); return; }
    if (paid > 0 && (!okDate(pon) || pon > TODAY_ISO)) { toast('Enter a valid date for the payment received'); return; }
    var no = val('pi-no').trim().replace(/[^A-Za-z0-9._\/-]/g, '').slice(0, 40);
    if (no && c.invoices.some(function (x) { return String(x.id).toLowerCase() === no.toLowerCase(); })) { toast('This client already has an invoice numbered ' + no); return; }
    var i = { id: no || nextInvId(), ms: ms, pct: 0, base: base, lines: [{ d: ms, q: 1, r: base }], rate: rate, igst: val('pi-ig') === '1', devs: [], paid: paid >= tot - 0.5 ? tot : paid, custom: true, past: true, date: date, due: due || date, notes: '', trig: '' };
    if (paid > 0) { i.paidOn = pon; i.ref = val('pi-ref').trim(); }
    var f = el('pi-f') && el('pi-f').files[0], warn = '';
    if (f) {
      try {
        var path = await GXFiles.put(c.id, f);
        i.docs = [{ name: f.name, size: f.size, kind: 'Signed invoice', path: path }];
        c.docs.unshift({ name: f.name, kind: 'Invoice', by: 'GoXL', date: TODAY_ISO, size: f.size, shared: false, path: path });
      } catch (e) { warn = ' The file could not be stored (' + (e.message || e) + '), so the invoice was saved without it.'; }
    }
    c.invoices.push(i);
    logA(c, 'Past invoice ' + i.id + ' added: ' + inr(tot) + (paid > 0 ? ', ' + inr(i.paid) + ' received' : '') + '.');
    save(); closeM(); render();
    toast('Past invoice ' + i.id + ' added for ' + c.name + '.' + warn);
  };

  // the button next to "+ New invoice" on the Invoices page and on a client's Invoices tab
  function addBtn(html) {
    html = String(html);
    if (html.indexOf('data-a="newInv"') < 0) html = html.replace(/(<button class="btn" data-a="editPay" data-v="([^"]*)">[^<]*<\/button>)/, function (m, all, v) {
      return all + '<button class="btn" data-a="pastInv" data-v="' + v + '">+ Add past invoice</button>';
    });
    return html.replace(/(<button class="btn acc" data-a="newInv" data-v="([^"]*)">[^<]*<\/button>)/, function (m, all, v) {
      return all + '<button class="btn" data-a="pastInv" data-v="' + v.split('|')[0] + '">+ Add past invoice</button>';
    });
  }
  var op = PG.invoices; PG.invoices = function () { return addBtn(op.apply(this, arguments)); };
  var ow = WT.invoices; if (typeof ow === 'function') WT.invoices = function (c) { return addBtn(ow.apply(this, arguments)); };
})();
