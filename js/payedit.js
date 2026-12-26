/* Correct a payment: change the amount received, the date or the reference, or clear it (mark unpaid again).
 * For a payment that was entered wrongly (wrong amount, or recorded before the money arrived).
 * Loaded after app.js and pastinv.js, before undo.js (uses ACT, C, DB, inr, esc, save, render, closeM, toast, logA, inv, invStatus, TODAY_ISO). */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var okDate = function (s) { return /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z')); };
  function find(v) { var p = String(v).split('|'), c = C(p[0]); return c ? [c, (c.invoices || []).find(function (x) { return x.id === p[1]; })] : []; }

  var open = ACT.openInv;
  ACT.openInv = function (v) {
    open.apply(this, arguments);
    var r = find(v), c = r[0], i = r[1], md = el('md');
    if (!c || !i || !md || (!i.date && !(i.paid > 0))) return;
    var t = inv(i).total;
    md.insertAdjacentHTML('beforeend', '<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:10px"><b class="sm">Correct the payment</b>' +
      '<p class="faint sm" style="margin:2px 0 6px">Entered a wrong amount, or marked it paid too soon? Set what was really received so far (including GST, total ' + inr(t) + ').</p>' +
      '<div class="row" style="flex-wrap:wrap"><label class="f" style="margin:0">Received so far (₹)<input id="pe-amt" class="inp tnum" type="number" min="0" value="' + (Math.round((i.paid || 0) * 100) / 100) + '" style="width:130px"></label>' +
      '<label class="f" style="margin:0">Received on<input id="pe-on" class="inp" type="date" max="' + TODAY_ISO + '" value="' + esc(i.paidOn || TODAY_ISO) + '"></label>' +
      '<label class="f" style="margin:0">Reference<input id="pe-ref" class="inp" value="' + esc(i.ref || '') + '" placeholder="UTR or cheque no."></label></div>' +
      '<div class="row" style="margin-top:6px"><button class="btn" data-a="payEdit" data-v="' + v + '">Save correction</button>' + (i.paid > 0 ? '<button class="btn" data-a="payClear" data-v="' + v + '">Clear payment (mark unpaid)</button>' : '') + '</div></div>');
  };

  function apply(v, amt, on, ref) {
    var r = find(v), c = r[0], i = r[1]; if (!c || !i) return;
    var t = inv(i).total, was = i.paid || 0;
    amt = Math.round(amt * 100) / 100;
    if (!(amt >= 0) || amt > t + 0.5) { toast('The amount received must be between 0 and the invoice total (' + inr(t) + ')'); return; }
    if (amt > 0 && (!okDate(on) || on > TODAY_ISO)) { toast('Enter the date the money was received (not in the future)'); return; }
    i.paid = amt >= t - 0.5 ? t : amt;
    if (amt > 0) { i.paidOn = on; i.ref = ref; } else { i.paidOn = null; i.ref = ''; }
    if (i.paid === was) { toast('No change: the amount received is still ' + inr(was)); return; }
    logA(c, 'Payment on ' + i.id + ' corrected: ' + inr(was) + ' → ' + inr(i.paid) + '.');
    save(); closeM(); render();
    toast('Payment corrected: ' + inr(was) + ' → ' + inr(i.paid) + ' (' + invStatus(c, i) + '). Undo is available.');
  }
  ACT.payEdit = function (v) { apply(v, +el('pe-amt').value, el('pe-on').value, el('pe-ref').value.trim()); };
  ACT.payClear = function (v) { apply(v, 0, '', ''); };
})();
