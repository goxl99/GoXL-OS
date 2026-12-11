/* Sales pipeline: leads, proposals and contracts.
 * The first version of these pages could only list records. This module adds what was missing:
 *   - Proposals: add by hand, edit, move through Draft / Sent / Negotiating / Accepted / Rejected, attach the file,
 *     delete, and start a contract from an accepted proposal. The AI "Upload final proposal" flow is unchanged.
 *   - Contracts: open and edit, Draft / Sent / Signed / Expired / Terminated, mark signed, attach the signed file,
 *     print a draft agreement built from the client's plan and payment milestones, delete.
 *   - Leads: full edit, delete, "Create proposal", safe conversion to a client.
 * Moving a proposal or contract forward also moves the linked lead forward in CRM (never backwards).
 * Same permission model as everywhere else: view access reads, edit access changes (the database enforces it too).
 * Loaded after app.js (uses S, DB, ACT, PG, C, esc, hd, pill, toast, modal, closeM, save, render, can, effAs, go, logA,
 * fd, fdy, D0, inr, TODAY_ISO, LSTAGES, CO, printDoc, GXFiles, ME_NAME). */
(function () {
  'use strict';

  var P_STATUS = ['Draft', 'Sent', 'Negotiating', 'Accepted', 'Rejected'];
  var K_STATUS = ['Draft', 'Sent', 'Signed', 'Expired', 'Terminated'];
  var SOURCES = ['Referral', 'LinkedIn', 'Website', 'Event', 'WhatsApp', 'Cold outreach', 'Manual', 'Other'];

  var el = function (id) { return document.getElementById(id); };
  var val = function (id) { var e = el(id); return e ? e.value : ''; };
  var pCol = function (s) { return s === 'Accepted' ? 'g' : s === 'Rejected' ? 'r' : s === 'Draft' ? '' : 'a'; };
  var kCol = function (s) { return s === 'Signed' ? 'g' : s === 'Sent' ? 'b' : s === 'Draft' ? '' : 'r'; };
  var validISO = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00').getTime()); };
  var fdate = function (s) { return validISO(s) ? fdy(D0(s)) : '–'; };
  var plusDays = function (n) { var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var busy = false;

  // Edit rights follow the page level: Super Admin always; others need "edit" on that page.
  function canEdit(pg) {
    var as = effAs(); if (!as) return true;
    var u = DB.users.filter(function (x) { return x.id === as; })[0];
    return !!u && u.status !== 'Disabled' && (u.access || {})[pg] === 'edit';
  }
  function denied(pg) {
    if (canEdit(pg)) return false;
    toast('You can view this page but not change it');
    return true;
  }

  function freshId(prefix, arr) {
    var n = nextNum(arr);
    while (arr.some(function (x) { return x.id === prefix + n; })) n++;
    return prefix + n;
  }
  // Client codes: one more than the highest GXL-C-nnnn in use (counting clients breaks after a delete).
  function nextClientCode() {
    var m = 0;
    DB.clients.forEach(function (c) { var x = /(\d+)$/.exec(c.code || ''); if (x) m = Math.max(m, +x[1]); });
    return 'GXL-C-' + String(m + 1).padStart(4, '0');
  }
  function newClient(o) {
    return {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), code: nextClientCode(),
      name: o.name, founder: o.founder || '', city: o.city || '', industry: '', pm: ME_NAME(), status: o.status || 'Onboarding',
      start: o.start || TODAY_ISO, value: o.value || 0, vision: '', contractNo: o.contractNo || '',
      stages: [], deliverables: [], tasks: [], meetings: [], invoices: [], docs: [], activity: o.activity || [], weeks: {}
    };
  }
  function leadOf(o) { return o.lead ? DB.leads.filter(function (l) { return l.id === o.lead; })[0] : (o.cid ? DB.leads.filter(function (l) { return l.cid === o.cid; })[0] : null); }
  // move a lead forward in the pipeline, never backwards
  function advance(lead, stage) {
    if (!lead || lead.stage === 'Lost / On hold' || lead.stage === 'Active client') return;
    if (LSTAGES.indexOf(lead.stage) < LSTAGES.indexOf(stage)) lead.stage = stage;
  }
  function props() { return DB.proposals || (DB.proposals = []); }
  function conts() { return DB.contracts || (DB.contracts = []); }
  function findP(id) { return props().filter(function (p) { return p.id === id; })[0]; }
  function findK(id) { return conts().filter(function (k) { return k.id === id; })[0]; }

  function confirmBox(title, body, action, id) {
    modal('<h2>' + esc(title) + '</h2><p class="sm">' + body + '</p><div class="row"><button class="btn" style="background:var(--red);color:#fff" data-a="' + action + '" data-v="' + esc(id) + '">Delete</button><button class="btn" data-a="closeM">Cancel</button></div>');
  }

  /* ================= Leads ================= */

  function leadForm(l) {
    var ppl = {}; var owners = [];
    DB.team.map(function (m) { return m.n; }).concat((DB.users || []).filter(function (u) { return u.status !== 'Disabled' && u.role !== 'Client'; }).map(function (u) { return u.name; })).concat([ME_NAME(), l && l.owner])
      .forEach(function (n) { if (n && !ppl[n.toLowerCase()]) { ppl[n.toLowerCase()] = 1; owners.push(n); } });
    var src = (l && l.src) || 'Manual';
    var srcs = SOURCES.indexOf(src) < 0 ? SOURCES.concat([src]) : SOURCES;
    var o = function (arr, cur) { return arr.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join(''); };
    return '<label class="f">Company<input id="lc" value="' + esc(l ? l.company : '') + '"></label>' +
      '<div class="grid g2"><label class="f">City<input id="lci" value="' + esc(l ? l.city : '') + '"></label><label class="f">Founder<input id="lf" value="' + esc(l ? l.founder : '') + '"></label>' +
      '<label class="f">Source<select id="lsrc">' + o(srcs, src) + '</select></label><label class="f">Owner<select id="lown">' + o(owners, (l && l.owner) || ME_NAME()) + '</select></label>' +
      '<label class="f">Next follow-up<input id="lnx" type="date" value="' + esc(l ? l.next || '' : plusDays(3)) + '"></label>' +
      (l ? '<label class="f">Stage<select id="ls">' + o(LSTAGES, l.stage) + '</select></label>' : '') + '</div>' +
      '<label class="f">Notes<textarea id="ln2">' + esc(l ? l.notes : '') + '</textarea></label>';
  }
  function readLead() {
    var company = val('lc').trim(), nx = val('lnx');
    if (!company) { toast('Enter the company name'); return null; }
    if (nx && !validISO(nx)) { toast('Enter a valid follow-up date'); return null; }
    return { company: company, city: val('lci').trim(), founder: val('lf').trim(), src: val('lsrc') || 'Manual', owner: val('lown') || ME_NAME(), next: nx, notes: val('ln2') };
  }

  ACT.newLead = function () {
    if (denied('crm')) return;
    modal('<h2>New lead</h2>' + leadForm(null) + '<div class="row"><button class="btn pri" data-a="saveLead">Save lead</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.saveLead = function () {
    if (denied('crm')) return;
    var d = readLead(); if (!d) return;
    DB.leads.unshift({ id: freshId('L-', DB.leads), company: d.company, city: d.city, founder: d.founder, stage: 'New lead', src: d.src, owner: d.owner, next: d.next, notes: d.notes });
    save(); closeM(); render(); toast('Lead added');
  };
  ACT.openLead = function (id) {
    var l = DB.leads.filter(function (x) { return x.id === id; })[0];
    if (!l) { toast('That lead no longer exists'); return; }
    var ed = canEdit('crm');
    if (!ed) {
      modal('<h2>' + esc(l.company) + '</h2><p class="muted">' + esc(l.city) + ' · ' + esc(l.founder) + ' · source ' + esc(l.src) + '</p><p class="sm"><b>Stage:</b> ' + esc(l.stage) + '<br><b>Owner:</b> ' + esc(l.owner) + '<br><b>Next follow-up:</b> ' + fdate(l.next) + '</p><p class="sm">' + esc(l.notes) + '</p><div class="row">' + (l.cid ? '<button class="btn" data-a="openClient" data-v="' + esc(l.cid) + '">Open client workspace</button>' : '') + '<button class="btn" data-a="closeM">Close</button></div>');
      return;
    }
    modal('<h2>' + esc(l.company) + '</h2>' + leadForm(l) +
      '<div class="row"><button class="btn pri" data-a="saveLeadStage" data-v="' + esc(id) + '">Save</button>' +
      (l.cid ? '<button class="btn" data-a="openClient" data-v="' + esc(l.cid) + '">Open client workspace</button>' : '<button class="btn acc" data-a="convertLead" data-v="' + esc(id) + '">Convert to client</button>') +
      '<button class="btn" data-a="leadProposal" data-v="' + esc(id) + '">Create proposal</button>' +
      '<button class="btn ghost" data-a="delLead" data-v="' + esc(id) + '">Delete</button><button class="btn" data-a="closeM">Close</button></div>' +
      '<p class="faint sm" style="margin-top:12px">Converting copies this lead into a client record, so nothing is typed twice. The plan and tasks come later, when you upload the final proposal.</p>', true);
  };
  ACT.saveLeadStage = function (id) {
    if (denied('crm')) return;
    var l = DB.leads.filter(function (x) { return x.id === id; })[0]; if (!l) { toast('That lead no longer exists'); closeM(); render(); return; }
    var d = readLead(); if (!d) return;
    l.company = d.company; l.city = d.city; l.founder = d.founder; l.src = d.src; l.owner = d.owner; l.next = d.next; l.notes = d.notes;
    if (val('ls')) l.stage = val('ls');
    save(); closeM(); render(); toast('Lead updated');
  };
  ACT.delLead = function (id) {
    if (denied('crm')) return;
    var l = DB.leads.filter(function (x) { return x.id === id; })[0]; if (!l) return;
    confirmBox('Delete this lead?', '<b>' + esc(l.company) + '</b> will be removed from CRM.' + (l.cid ? ' The client workspace stays.' : '') + ' This cannot be undone.', 'delLeadGo', id);
  };
  ACT.delLeadGo = function (id) {
    if (denied('crm')) return;
    DB.leads = DB.leads.filter(function (x) { return x.id !== id; });
    props().forEach(function (p) { if (p.lead === id) p.lead = ''; });
    save(); closeM(); render(); toast('Lead deleted');
  };
  ACT.convertLead = function (id) {
    if (denied('crm')) return;
    var l = DB.leads.filter(function (x) { return x.id === id; })[0]; if (!l) { toast('That lead no longer exists'); return; }
    if (l.cid && C(l.cid)) { go('clients', { cid: l.cid, tab: 'overview' }); return; }
    var c = newClient({ name: l.company, founder: l.founder, city: l.city, start: plusDays(((8 - TODAY.getDay()) % 7) || 7), activity: [{ d: TODAY_ISO, t: 'Converted from lead ' + l.id + '.' }] });
    c.pm = l.owner || ME_NAME();
    DB.clients.push(c); l.cid = c.id; l.stage = 'Client onboarding';
    props().forEach(function (p) { if (p.lead === l.id && !p.cid) p.cid = c.id; });
    save(); closeM(); go('clients', { cid: c.id, tab: 'overview' });
    toast('Client created from the lead. Upload the final proposal to build the plan.');
  };
  ACT.leadProposal = function (id) { if (denied('proposals')) return; openProposal(null, { lead: id }); };

  /* ================= Proposals ================= */

  function linkOptions(sel) {
    var o = '<option value="">Not linked yet</option>';
    var ls = DB.leads.filter(function (l) { return !l.cid; });
    if (ls.length) o += '<optgroup label="Leads">' + ls.map(function (l) { return '<option value="L:' + esc(l.id) + '"' + (sel === 'L:' + l.id ? ' selected' : '') + '>' + esc(l.company) + '</option>'; }).join('') + '</optgroup>';
    if (DB.clients.length) o += '<optgroup label="Clients">' + DB.clients.map(function (c) { return '<option value="C:' + esc(c.id) + '"' + (sel === 'C:' + c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</optgroup>';
    return o;
  }
  function targetName(p) {
    var c = p.cid && C(p.cid);
    if (c) return esc(c.name);
    var l = p.lead && DB.leads.filter(function (x) { return x.id === p.lead; })[0];
    return l ? 'Lead: ' + esc(l.company) : '<span class="faint">Not linked</span>';
  }

  PG.proposals = function () {
    var ed = canEdit('proposals'), L = props();
    var counts = P_STATUS.map(function (s) { return pill(s + ' ' + L.filter(function (p) { return p.status === s; }).length, pCol(s)); }).join(' ');
    var right = ed ? '<div class="row"><button class="btn" data-a="propNew">+ New proposal</button><button class="btn pri" data-a="intake">Upload final proposal</button></div>' : '';
    return hd('Proposals', 'Track each proposal from draft to accepted. When the client agrees, upload the final version to build the project.', right) +
      '<div class="card" style="margin-bottom:14px"><h3>How it works</h3><div class="grid g4"><div><b>1. Draft and send</b><p class="muted sm">Add the proposal here with its value, then set it to Sent.</p></div><div><b>2. Finalise</b><p class="muted sm">Agree changes with the client; move it to Negotiating, then Accepted.</p></div><div><b>3. Upload</b><p class="muted sm">Upload the final PDF. Claude drafts stages, deliverables, payments and tasks.</p></div><div><b>4. Contract and start</b><p class="muted sm">Create the contract from the accepted proposal, then start the project.</p></div></div></div>' +
      (L.length ? '<div class="row" style="margin-bottom:10px">' + counts + '</div>' : '') +
      (L.length ? '<div class="card tw"><table><thead><tr><th>Proposal</th><th>Client / lead</th><th>Value (excl. GST)</th><th>Status</th><th>Sent</th><th>File</th></tr></thead><tbody>' +
        L.map(function (p) {
          return '<tr class="click" data-a="propOpen" data-v="' + esc(p.id) + '"><td><b>' + esc(p.name) + '</b><div class="faint sm">' + esc(p.id) + '</div></td><td>' + targetName(p) + '</td><td class="tnum">' + inr(+p.value || 0) + '</td><td>' + pill(p.status || 'Draft', pCol(p.status)) + '</td><td>' + fdate(p.sent) + '</td><td class="sm">' + (esc(p.file) || '<span class="faint">not uploaded</span>') + (p.imported ? ' ' + pill('plan imported', 'g') : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="card empty"><b style="color:var(--g1)">No proposals yet</b><p>' + (ed ? 'Use New proposal to record one you are preparing, or Upload final proposal to build a project from an agreed one.' : 'Nothing has been added yet.') + '</p></div>');
  };

  function openProposal(id, pre) {
    var p = id ? findP(id) : null;
    if (id && !p) { toast('That proposal no longer exists'); return; }
    var ed = canEdit('proposals');
    var d = p || { name: '', value: '', status: 'Draft', sent: '', file: '', notes: '' };
    if (pre && pre.lead) { var pl = DB.leads.filter(function (l) { return l.id === pre.lead; })[0]; if (pl) { d = Object.assign({}, d, { lead: pl.id, name: 'Proposal for ' + pl.company }); if (pl.cid) d.cid = pl.cid; } }
    var sel = d.cid && C(d.cid) ? 'C:' + d.cid : d.lead ? 'L:' + d.lead : '';
    var dis = ed ? '' : ' disabled';
    var c = d.cid && C(d.cid);
    modal('<h2>' + (p ? esc(p.name) : 'New proposal') + '</h2>' +
      '<label class="f">Proposal name<input id="pn"' + dis + ' value="' + esc(d.name) + '" placeholder="e.g. Growth plan for Aspire Packaging"></label>' +
      '<div class="grid g2"><label class="f">Client or lead<select id="pl"' + dis + '>' + linkOptions(sel) + '</select></label>' +
      '<label class="f">Value excl. GST (₹)<input id="pv" type="number" min="0"' + dis + ' value="' + esc(d.value) + '"></label>' +
      '<label class="f">Status<select id="ps"' + dis + '>' + P_STATUS.map(function (s) { return '<option' + (s === (d.status || 'Draft') ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Date sent<input id="pd" type="date"' + dis + ' value="' + esc(d.sent || '') + '"></label></div>' +
      '<label class="f">File name<input id="pfn"' + dis + ' value="' + esc(d.file || '') + '" placeholder="Proposal.pdf"></label>' +
      (ed ? '<label class="f">Attach the file (optional)<input id="pf" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"></label><p class="faint sm" style="margin:-4px 0 8px">Files are stored privately in the client workspace. Choose a client above to attach a file; a lead has no workspace yet, so only the file name is kept.</p>' : '') +
      (d.path ? '<div class="row" style="margin-bottom:8px"><button class="btn sm" data-a="fileOpen" data-v="' + esc(d.path) + '">Open the attached file</button></div>' : '') +
      '<label class="f">Notes<textarea id="pnt"' + dis + '>' + esc(d.notes || '') + '</textarea></label>' +
      '<div class="row">' + (ed ? '<button class="btn pri" data-a="propSave" data-v="' + esc(p ? p.id : '') + '">' + (p ? 'Save changes' : 'Add proposal') + '</button>' : '') +
      (p && canEdit('contracts') ? '<button class="btn acc" data-a="propContract" data-v="' + esc(p.id) + '">Create contract</button>' : '') +
      (c ? '<button class="btn" data-a="openClient" data-v="' + esc(c.id) + '">Open client</button>' : '') +
      (p && ed ? '<button class="btn ghost" data-a="propDel" data-v="' + esc(p.id) + '">Delete</button>' : '') + '<button class="btn" data-a="closeM">Close</button></div>', true);
  }
  ACT.propNew = function () { if (denied('proposals')) return; openProposal(null); };
  ACT.propOpen = function (id) { openProposal(id); };

  ACT.propSave = async function (id) {
    if (denied('proposals') || busy) return;
    var p = id ? findP(id) : null;
    if (id && !p) { toast('That proposal no longer exists'); closeM(); render(); return; }
    var name = val('pn').trim(), v = val('pv') === '' ? 0 : Number(val('pv')), st = val('ps'), sent = val('pd'), link = val('pl');
    if (!name) { toast('Enter a proposal name'); return; }
    if (!isFinite(v) || v < 0) { toast('Enter the value as a number, 0 or more'); return; }
    if (sent && !validISO(sent)) { toast('Enter a valid date sent'); return; }
    if (st !== 'Draft' && !sent) sent = TODAY_ISO;
    var cid = '', lid = '';
    if (link.indexOf('C:') === 0 && C(link.slice(2))) cid = link.slice(2);
    else if (link.indexOf('L:') === 0) lid = link.slice(2);
    var lead = lid ? DB.leads.filter(function (l) { return l.id === lid; })[0] : null;
    if (lead && lead.cid && C(lead.cid)) { cid = lead.cid; }
    var c = cid ? C(cid) : null;
    var fileName = val('pfn').trim(), path = p ? p.path || '' : '';
    var f = el('pf') && el('pf').files[0];
    if (f) {
      if (!c) { fileName = fileName || f.name; toast('Saved the file name only. Link a client to store the file itself.'); }
      else {
        busy = true; toast('Uploading…');
        try { path = await GXFiles.put(c.id, f); fileName = f.name; c.docs.unshift({ name: f.name, kind: 'Proposal', by: 'GoXL', date: TODAY_ISO, size: f.size, shared: false, path: path }); }
        catch (e) { busy = false; toast('Upload failed: ' + (e.message || e)); return; }
        busy = false;
      }
    }
    if (id && !findP(id)) { toast('That proposal was deleted while you were editing'); closeM(); render(); return; }
    var rec = p || { id: freshId('P-', props()) };
    Object.assign(rec, { cid: cid || undefined, lead: (lead ? lead.id : '') || (cid ? (leadOf({ cid: cid }) || {}).id : '') || '', name: name, value: v, status: st, sent: sent, file: fileName, path: path || undefined, notes: val('pnt') });
    if (!p) props().push(rec);
    var tl = lead || leadOf(rec);
    if (st === 'Sent') advance(tl, 'Proposal sent');
    else if (st === 'Negotiating' || st === 'Accepted') advance(tl, 'Negotiation');
    else if (st === 'Rejected' && tl && tl.stage !== 'Active client') tl.stage = 'Lost / On hold';
    if (c) logA(c, 'Proposal "' + name + '" ' + (p ? 'updated' : 'added') + ' (' + st + ').');
    save(); closeM(); render(); toast(p ? 'Proposal updated' : 'Proposal added');
  };
  ACT.propDel = function (id) {
    if (denied('proposals')) return;
    var p = findP(id); if (!p) return;
    confirmBox('Delete this proposal?', '<b>' + esc(p.name) + '</b> will be removed.' + (p.imported ? ' The project it created stays.' : '') + ' This cannot be undone.', 'propDelGo', id);
  };
  ACT.propDelGo = function (id) {
    if (denied('proposals')) return;
    DB.proposals = props().filter(function (p) { return p.id !== id; });
    save(); closeM(); render(); toast('Proposal deleted');
  };
  ACT.propContract = function (id) {
    if (denied('contracts')) return;
    var p = findP(id); if (!p) return;
    var lead = leadOf(p), c = p.cid && C(p.cid);
    openContract(null, { lead: lead ? lead.id : '', pid: p.id, cid: c ? c.id : '', name: c ? '' : (lead ? lead.company : ''), founder: lead ? lead.founder : '', city: lead ? lead.city : '', value: p.value, file: p.file });
  };

  /* ================= Contracts ================= */

  function fyOf(iso) {
    var d = validISO(iso) ? D0(iso) : TODAY, y = d.getFullYear(), s = d.getMonth() >= 3 ? y : y - 1;
    return s + '-' + String(s + 1).slice(2);
  }
  function suggestNo(iso) {
    var fy = fyOf(iso), pre = 'GoXL/' + fy + '/', m = 0;
    conts().forEach(function (k) { if (String(k.no || '').indexOf(pre) === 0) { var x = /(\d+)$/.exec(k.no); if (x) m = Math.max(m, +x[1]); } });
    return pre + String(m + 1).padStart(3, '0');
  }
  var contractValue = function (k, c) { return +k.value || (c && +c.value) || 0; };
  // "Signed" past its end date reads as ended without changing the stored status
  function shownStatus(k) { return k.status === 'Signed' && validISO(k.end) && k.end < TODAY_ISO ? 'Ended' : k.status; }

  PG.contracts = function () {
    var ed = canEdit('contracts'), L = conts();
    var signed = L.filter(function (k) { return k.status === 'Signed'; });
    var sv = signed.reduce(function (a, k) { return a + contractValue(k, C(k.cid)); }, 0);
    var soon = signed.filter(function (k) { return validISO(k.end) && k.end >= TODAY_ISO && Math.round((D0(k.end) - TODAY) / 864e5) <= 30; }).length;
    var right = ed ? '<button class="btn pri" data-a="addContract">+ Add contract</button>' : '';
    return hd('Contracts', 'Signed agreements and their dates. Payment milestones feed the invoices.', right) +
      (L.length ? '<div class="row" style="margin-bottom:10px">' + pill('Signed ' + signed.length + ' · ' + inr(sv), 'g') + ' ' + pill('Draft ' + L.filter(function (k) { return k.status === 'Draft'; }).length) + ' ' + pill('Sent ' + L.filter(function (k) { return k.status === 'Sent'; }).length, 'b') + (soon ? ' ' + pill(soon + ' ending within 30 days', 'a') : '') + '</div>' : '') +
      (L.length ? '<div class="card tw"><table><thead><tr><th>Contract</th><th>Client</th><th>Status</th><th>Start</th><th>End</th><th>Value (excl. GST)</th><th>Payment milestones</th><th>File</th></tr></thead><tbody>' +
        L.map(function (k) {
          var c = C(k.cid), ss = shownStatus(k);
          return '<tr class="click" data-a="contOpen" data-v="' + esc(k.id) + '"><td><b>' + esc(k.no) + '</b><div class="faint sm">' + esc(k.version || '') + '</div></td><td>' + (c ? esc(c.name) : '<span class="faint">Client removed</span>') + '</td><td>' + pill(ss, ss === 'Ended' ? 'a' : kCol(k.status)) + '</td><td>' + fdate(k.start) + '</td><td>' + fdate(k.end) + '</td><td class="tnum">' + (contractValue(k, c) ? inr(contractValue(k, c)) : '–') + '</td><td class="sm">' + (c ? (c.invoices || []).map(function (i) { return i.pct + '% ' + inr(i.base); }).join(' · ') : '') + '</td><td class="sm">' + esc(k.file) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="card empty"><b style="color:var(--g1)">No contracts yet</b><p>' + (ed ? 'Use Add contract to enter one by hand, for example for a client who signed before GoXL OS, or create one from an accepted proposal.' : 'Nothing has been added yet.') + '</p></div>');
  };

  // One form for both adding and editing a contract. Field ids are kept from the first version.
  function openContract(id, pre) {
    var k = id ? findK(id) : null;
    if (id && !k) { toast('That contract no longer exists'); return; }
    var ed = canEdit('contracts'), pr = pre || {};
    var c = k ? C(k.cid) : pr.cid ? C(pr.cid) : null;
    var start = k ? k.start : TODAY_ISO;
    var dis = ed ? '' : ' disabled';
    var head = k ? '<h2>' + esc(k.no) + ' ' + pill(shownStatus(k), shownStatus(k) === 'Ended' ? 'a' : kCol(k.status)) + '</h2>' + (c ? '<p class="muted sm">' + esc(c.name) + '</p>' : '<p class="od sm">The client of this contract was removed.</p>')
      : '<h2>Add contract</h2><p class="muted sm">For a client who signed before GoXL OS, or from an accepted proposal. Pick an existing client, or type a new client name to create the workspace. Afterwards, open the client and use Portal access to create their login.</p>';
    var clientBlock = k ? '' :
      '<input type="hidden" id="klead" value="' + esc(pr.lead || '') + '"><input type="hidden" id="kprop" value="' + esc(pr.pid || '') + '">' +
      '<div class="grid g2"><label class="f">Existing client<select id="kc"><option value="">New client (fill in below)</option>' + DB.clients.map(function (x) { return '<option value="' + esc(x.id) + '"' + (c && c.id === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label><label class="f">New client name<input id="kn" value="' + esc(pr.name || '') + '" placeholder="e.g. Blissnack"></label>' +
      '<label class="f">Founder / contact<input id="kf" value="' + esc(pr.founder || '') + '"></label><label class="f">City<input id="kcity" value="' + esc(pr.city || 'Vadodara') + '"></label></div>';
    modal(head + clientBlock +
      '<div class="grid g2"><label class="f">Contract number<input id="kno"' + dis + ' value="' + esc(k ? k.no : suggestNo(start)) + '" placeholder="GoXL/2026-27/001"></label>' +
      '<label class="f">Status<select id="kst"' + dis + '>' + K_STATUS.map(function (s) { return '<option' + (s === (k ? k.status : 'Signed') ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Start date<input id="ks" type="date"' + dis + ' value="' + esc(start) + '"></label><label class="f">End date<input id="ke" type="date"' + dis + ' value="' + esc(k ? k.end || '' : '') + '"></label>' +
      '<label class="f">Value excl. GST (₹)<input id="kv" type="number" min="0"' + dis + ' value="' + esc(k ? (k.value == null ? '' : k.value) : (pr.value || '')) + '" placeholder="0"></label>' +
      '<label class="f">Version<input id="kver"' + dis + ' value="' + esc(k ? k.version || 'v1' : 'v1') + '"></label>' +
      '<label class="f">Contract file name (optional)<input id="kfile"' + dis + ' value="' + esc(k ? (k.file === 'Entered by hand' ? '' : k.file || '') : pr.file || '') + '" placeholder="Agreement.pdf"></label>' +
      (ed ? '<label class="f">Attach the signed file (optional)<input id="kf2" type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"></label>' : '') + '</div>' +
      (k && k.signedOn ? '<p class="sm faint">Signed on ' + fdate(k.signedOn) + '.</p>' : '') +
      (k && k.path ? '<div class="row" style="margin-bottom:8px"><button class="btn sm" data-a="fileOpen" data-v="' + esc(k.path) + '">Open the attached file</button></div>' : '') +
      '<div class="row">' + (ed ? '<button class="btn pri" data-a="saveContract" data-v="' + esc(k ? k.id : '') + '">' + (k ? 'Save changes' : 'Save contract') + '</button>' : '') +
      (k && ed && k.status !== 'Signed' ? '<button class="btn acc" data-a="contSign" data-v="' + esc(k.id) + '">Mark as signed</button>' : '') +
      (k && c ? '<button class="btn" data-a="contAgreement" data-v="' + esc(k.id) + '">Print draft agreement</button><button class="btn" data-a="openClient" data-v="' + esc(c.id) + '">Open client</button>' : '') +
      (k && ed ? '<button class="btn ghost" data-a="contDel" data-v="' + esc(k.id) + '">Delete</button>' : '') + '<button class="btn" data-a="closeM">' + (ed ? 'Cancel' : 'Close') + '</button></div>', true);
  }
  ACT.addContract = function () { if (denied('contracts')) return; openContract(null); };
  ACT.contOpen = function (id) { openContract(id); };

  function syncLeadFor(k, c) {
    var lead = c ? leadOf({ cid: c.id }) : null;
    if (k.status === 'Sent') advance(lead, 'Contract sent');
    else if (k.status === 'Signed') advance(lead, 'Contract signed');
  }

  ACT.saveContract = async function (id) {
    if (denied('contracts') || busy) return;
    var k = id ? findK(id) : null;
    if (id && !k) { toast('That contract no longer exists'); closeM(); render(); return; }
    var c = k ? C(k.cid) : C(val('kc'));
    var nn = val('kn').trim(), no = val('kno').trim(), st = val('kst'), sd = val('ks'), en = val('ke'), vr = val('kver').trim() || 'v1';
    var vv = val('kv') === '' ? 0 : Number(val('kv'));
    if (!k && !c && !nn) { toast('Pick a client or type a new client name'); return; }
    if (!no) { toast('Enter the contract number'); return; }
    if (!isFinite(vv) || vv < 0) { toast('Enter the value as a number, 0 or more'); return; }
    if (!validISO(sd) || !validISO(en) || en < sd) { toast('Enter a start date and an end date after it'); return; }
    if (conts().some(function (x) { return x.no === no && (!k || x.id !== k.id); })) { toast('That contract number is already used'); return; }
    var fileName = val('kfile').trim(), path = k ? k.path || '' : '';
    var f = el('kf2') && el('kf2').files[0];
    // create the client first (in memory) so a file can be stored in its folder
    var created = false;
    if (!k && !c) {
      c = newClient({ name: nn, founder: val('kf').trim(), city: val('kcity').trim(), status: 'Active', start: sd, value: vv, contractNo: no, activity: [{ d: TODAY_ISO, t: 'Client added by hand with contract ' + no + '.' }] });
      created = true;
      var ld = val('klead') && DB.leads.filter(function (l) { return l.id === val('klead'); })[0];
      if (ld && !ld.cid) { ld.cid = c.id; props().forEach(function (x) { if (x.lead === ld.id && !x.cid) x.cid = c.id; }); }
      else if (val('kprop')) { var pp = findP(val('kprop')); if (pp && !pp.cid) pp.cid = c.id; }
    }
    if (f) {
      if (!c) { toast('This contract has no client to store the file under'); return; }
      busy = true; toast('Uploading…');
      try { path = await GXFiles.put(c.id, f); fileName = f.name; c.docs.unshift({ name: f.name, kind: 'Contract', by: 'GoXL', date: TODAY_ISO, size: f.size, shared: false, path: path }); }
      catch (e) { busy = false; toast('Upload failed: ' + (e.message || e)); return; }
      busy = false;
    }
    if (created) DB.clients.push(c);
    else if (!k) { c.contractNo = no; if (vv && !c.value) c.value = vv; logA(c, 'Contract ' + no + ' recorded.'); }
    if (k) {
      if (!findK(k.id)) { toast('That contract was deleted while you were editing'); closeM(); render(); return; }
      var wasSigned = k.status === 'Signed';
      k.no = no; k.status = st; k.start = sd; k.end = en; k.version = vr; k.value = vv || undefined; k.file = fileName || k.file || 'Entered by hand'; if (path) k.path = path;
      if (st === 'Signed' && !k.signedOn) k.signedOn = TODAY_ISO;
      if (st !== 'Signed') k.signedOn = undefined;
      if (c) { c.contractNo = no; if (st === 'Signed' && !wasSigned) logA(c, 'Contract ' + no + ' signed.'); else logA(c, 'Contract ' + no + ' updated (' + st + ').'); }
    } else {
      k = { id: freshId('K-', conts()), cid: c.id, no: no, status: st, start: sd, end: en, file: fileName || 'Entered by hand', version: vr, value: vv || undefined };
      if (path) k.path = path;
      if (st === 'Signed') k.signedOn = TODAY_ISO;
      conts().push(k);
    }
    syncLeadFor(k, c);
    save(); closeM();
    if (S.page !== 'contracts') go('contracts'); else render();
    toast(id ? 'Contract updated' : 'Contract saved. Open the client, then Portal access, to create their login.');
  };

  ACT.contSign = function (id) {
    if (denied('contracts')) return;
    var k = findK(id); if (!k) return;
    var c = C(k.cid);
    k.status = 'Signed'; k.signedOn = TODAY_ISO;
    if (c) { c.contractNo = k.no; logA(c, 'Contract ' + k.no + ' signed.'); }
    syncLeadFor(k, c);
    save(); closeM(); render(); toast('Contract marked as signed');
  };
  ACT.contDel = function (id) {
    if (denied('contracts')) return;
    var k = findK(id); if (!k) return;
    confirmBox('Delete this contract?', '<b>' + esc(k.no) + '</b> will be removed from Contracts. The client, invoices and any uploaded file stay. This cannot be undone.', 'contDelGo', id);
  };
  ACT.contDelGo = function (id) {
    if (denied('contracts')) return;
    var k = findK(id); if (!k) { closeM(); return; }
    var c = C(k.cid);
    DB.contracts = conts().filter(function (x) { return x.id !== id; });
    if (c) { if (c.contractNo === k.no) c.contractNo = ''; logA(c, 'Contract ' + k.no + ' removed.'); }
    save(); closeM(); render(); toast('Contract deleted');
  };

  /* ---- printable draft agreement, built from what GoXL OS already knows about the client ---- */
  function dayLabel(c, n) { try { return fdy(dayDate(c, n)); } catch (e) { return 'day ' + n; } }
  function agreementDoc(k, c) {
    var total = contractValue(k, c), gst = Math.round(total * 0.18);
    var prop = props().filter(function (p) { return p.cid === c.id; })[0];
    var h = function (t) { return '<h3 style="margin:16px 0 6px;font:700 14px Montserrat,sans-serif;color:#1B4332">' + t + '</h3>'; };
    var scope = (c.stages && c.stages.length)
      ? '<p>GoXL will deliver the following programme of work' + (c.start ? ' starting on ' + fdate(c.start) : '') + ':</p><ol>' + c.stages.map(function (s) { return '<li><b>' + esc(s.name) + '</b>' + (s.tag ? ' (' + esc(s.tag) + ')' : '') + ', up to day ' + s.to + '</li>'; }).join('') + '</ol>' +
        ((c.deliverables || []).length ? '<p><b>Deliverables</b></p><ul>' + c.deliverables.map(function (d) { return '<li>' + esc(d.id) + ' ' + esc(d.name) + ' (day ' + d.due + ')</li>'; }).join('') + '</ul>' : '')
      : '<p>The scope of work is as set out in the accepted proposal' + (prop ? ' "' + esc(prop.name) + '"' : '') + ', which forms part of this agreement.</p>';
    var pay = (c.invoices && c.invoices.length)
      ? '<table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left">Milestone</th><th>Share</th><th style="text-align:right">Amount excl. GST</th></tr></thead><tbody>' + c.invoices.map(function (i) { return '<tr><td>' + esc(i.ms) + '</td><td style="text-align:center">' + i.pct + '%</td><td style="text-align:right">' + inr(i.base) + '</td></tr>'; }).join('') + '</tbody></table>'
      : '<p>Payment milestones will be agreed in writing and recorded in the invoices.</p>';
    var need = (c.tasks || []).filter(function (t) { return t.owner === 'Client' && (t.type === 'upload' || t.type === 'info'); }).slice(0, 12);
    return '<div class="doc"><div class="dh"><img src="' + LOGO_WM + '" alt="GoXL" style="height:34px"><div style="text-align:right"><h2 style="margin:0;font:700 20px Montserrat,sans-serif;color:#1B4332">SERVICE AGREEMENT</h2><div>' + esc(k.no) + ' · ' + esc(k.version || 'v1') + (k.status === 'Signed' ? '' : ' · DRAFT') + '</div></div></div>' +
      '<p>This agreement is made on <b>' + fdate(k.signedOn || k.start) + '</b> between:</p>' +
      '<p><b>' + esc(CO.name) + '</b>, ' + esc(CO.addr) + ' ("GoXL"), and<br><b>' + esc(c.name) + '</b>' + (c.founder ? ', represented by ' + esc(c.founder) : '') + (c.city ? ', ' + esc(c.city) : '') + ' ("the Client").</p>' +
      h('1. Term') + '<p>This agreement starts on <b>' + fdate(k.start) + '</b> and runs until <b>' + fdate(k.end) + '</b>, unless ended earlier under clause 7.</p>' +
      h('2. Scope of work') + scope +
      h('3. Fees and payment') + '<p>The fee is <b>' + inr(total) + '</b> excluding GST (GST at 18%: ' + inr(gst) + '; total ' + inr(total + gst) + '). Payment is due in these milestones, within 7 days of each invoice:</p>' + pay +
      h('4. What the Client provides') + (need.length ? '<ul>' + need.map(function (t) { return '<li>' + esc(t.title) + '</li>'; }).join('') + '</ul>' : '<p>The Client will share the documents, information and access GoXL reasonably asks for, on time, and name one contact person for the engagement.</p>') +
      h('5. Confidentiality') + '<p>Each party will keep the other\'s confidential information private and use it only for this engagement. This continues for two years after the agreement ends.</p>' +
      h('6. Ownership and liability') + '<p>Deliverables become the Client\'s property once paid for in full. GoXL provides advice and support; business decisions and results remain the Client\'s responsibility. GoXL\'s total liability is limited to the fees paid under this agreement.</p>' +
      h('7. Ending the agreement') + '<p>Either party may end this agreement with 30 days\' written notice. Fees for work done up to the end date remain payable.</p>' +
      h('8. Governing law') + '<p>This agreement is governed by the laws of India. The courts at Vadodara, Gujarat have jurisdiction.</p>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:40px"><div>For ' + esc(CO.name) + '<br><br><br>_____________________<br>Name and date</div><div>For ' + esc(c.name) + '<br><br><br>_____________________<br>Name and date</div></div>' +
      '<div class="ft">Draft prepared in GoXL OS from the records for ' + esc(c.name) + '. Have it reviewed by your legal adviser before it is signed.</div></div>';
  }
  ACT.contAgreement = function (id) {
    var k = findK(id), c = k && C(k.cid);
    if (!k || !c) { toast('This contract has no client to build the agreement from'); return; }
    printDoc(agreementDoc(k, c));
  };
})();
