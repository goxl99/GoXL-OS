/* Sales pipeline: leads, proposals and contracts.
 * The first version of these pages could only list records. This module adds what was missing:
 *   - Proposals: add by hand, edit, move through Draft / Sent / Negotiating / Accepted / Rejected, attach the file,
 *     delete, and start a contract from an accepted proposal. The AI "Build project plan" flow (app.js intake) now needs a client that already has a project code.
 *   - Contracts: open and edit, Draft / Sent / Signed / Expired / Terminated, mark signed, attach the signed file,
 *     print a draft agreement built from the client's plan and payment milestones, delete.
 *   - Leads: full edit, delete, "Create proposal", safe conversion to a client.
 * Moving a proposal or contract forward also moves the linked lead forward in CRM (never backwards).
 * Pipeline: meeting -> proposal -> contract Signed + advance received -> "Create project code". A client record (GXL-C code) is
 * created only by that last step; before it the company is a lead and its proposals/contracts hang off the lead.
 * Upload on the proposal and contract forms reads the file (PDF, Word, photo) with the `ai` function (feature "extract") and
 * only fills the form; nothing is saved until the person presses Save. Files of a lead are stored under _sales/.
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

  /* ================= Pipeline rules =================
   * meeting -> proposal -> contract signed + advance received -> project code.
   * A client record (and its GXL-C code) exists only after the last step. Until then the company is a lead, and its
   * proposals and contracts hang off the lead (proposal.lead / contract.lead, no cid). */
  var GST = 18;
  function advOf(k) {
    var a = (k && k.adv) || {}, amount = Number(a.amount) || 0;
    return { pct: Number(a.pct) || 0, amount: amount, on: a.on || '', ref: a.ref || '', received: amount > 0 && validISO(a.on) };
  }
  function ready(k) { return !!k && !k.cid && k.status === 'Signed' && advOf(k).received; }
  function contractsOfLead(l) { return conts().filter(function (k) { return k.lead === l.id; }); }
  function missingFor(l) {
    var ks = contractsOfLead(l);
    if (!ks.length) return 'There is no contract yet. Add the contract first.';
    if (!ks.some(function (k) { return k.status === 'Signed'; })) return 'The contract is not signed yet. Mark it as signed first.';
    return 'The advance is not recorded yet. Enter the amount received and the date on the contract.';
  }
  // the five steps shown on a lead
  function trail(l) {
    var si = LSTAGES.indexOf(l.stage), live = si >= 0 && si < LSTAGES.indexOf('Lost / On hold');
    var ps = props().filter(function (p) { return p.lead === l.id || (l.cid && p.cid === l.cid); });
    var ks = conts().filter(function (k) { return k.lead === l.id || (l.cid && k.cid === l.cid); });
    var c = l.cid && C(l.cid);
    var steps = [
      ['Meeting', live && si >= 2],
      ['Proposal sent', ps.some(function (p) { return ['Sent', 'Negotiating', 'Accepted'].indexOf(p.status) >= 0; }) || (live && si >= 5)],
      ['Contract signed', ks.some(function (k) { return k.status === 'Signed'; }) || (live && si >= 9)],
      ['Advance received', ks.some(function (k) { return advOf(k).received; }) || !!c],
      [c ? 'Project code ' + c.code : 'Project code', !!c]
    ];
    return '<div class="row" style="margin:6px 0 10px;flex-wrap:wrap">' + steps.map(function (s, i) { return pill((s[1] ? '✓ ' : (i + 1) + '. ') + s[0], s[1] ? 'g' : ''); }).join(' ') + '</div>';
  }
  function activate(k) {
    var l = leadOf(k);
    if (k.cid && C(k.cid)) { closeM(); go('clients', { cid: k.cid, tab: 'overview' }); return; }
    if (!ready(k)) { toast(k.status !== 'Signed' ? 'Sign the contract first' : 'Record the advance (amount and date) first'); return; }
    var a = advOf(k), total = contractValue(k, null);
    var c = newClient({
      name: (l && l.company) || k.party || 'New client', founder: l ? l.founder : '', city: l ? l.city : '',
      status: validISO(k.start) && k.start <= TODAY_ISO ? 'Active' : 'Onboarding', start: validISO(k.start) ? k.start : TODAY_ISO, value: total, contractNo: k.no,
      activity: [{ d: TODAY_ISO, t: 'Project code issued: contract ' + k.no + ' signed and an advance of ' + inr(a.amount) + ' received.' }]
    });
    if (l && l.owner) c.pm = l.owner;
    var base = Math.round(a.amount / (1 + GST / 100) * 100) / 100;
    c.invoices.push({ id: 'INV-' + String(c.id).slice(-3) + '-1', ms: 'Advance', pct: a.pct || (total ? Math.round(base / total * 100) : 0), base: base, date: a.on, due: a.on, paid: a.amount, paidOn: a.on, ref: a.ref, trig: null, devs: [], advance: true });
    // files kept while it was a lead now appear in the client's documents
    props().filter(function (p) { return l && p.lead === l.id; }).forEach(function (p) {
      p.cid = c.id;
      if (p.path) c.docs.push({ name: p.file || 'Proposal', kind: 'Proposal', by: 'GoXL', date: TODAY_ISO, shared: false, path: p.path });
    });
    conts().filter(function (x) { return l && x.lead === l.id && !x.cid; }).forEach(function (x) {
      x.cid = c.id;
      if (x.path) c.docs.push({ name: x.file || 'Contract', kind: 'Contract', by: 'GoXL', date: TODAY_ISO, shared: false, path: x.path });
    });
    DB.clients.push(c); k.cid = c.id;
    if (l) { l.cid = c.id; advance(l, 'Client onboarding'); }
    save(); closeM(); go('clients', { cid: c.id, tab: 'overview' });
    toast('Project code ' + c.code + ' created for ' + c.name + '. Build the project plan from the proposal next.');
  }

  /* ================= Reading an uploaded document =================
   * PDFs and photos go to GoXL Intelligence as they are. Word (.docx) files are unzipped here in the browser and sent as text.
   * The answer only fills the form; nothing is saved until the person checks it and presses Save. */
  var MAX_READ = 6 * 1024 * 1024, xseq = 0;
  window.GXDocRead = function (f) { return docParts(f); };
  function userErr(m) { var e = new Error(m); e.user = true; return e; }
  // reads the text files inside a zip-based Office file (docx, xlsx) in the browser
  async function zipTexts(f, want, what) {
    if (typeof DecompressionStream === 'undefined') throw userErr('This browser cannot open ' + what + ' files. Save the file as a PDF and upload that.');
    var buf = new Uint8Array(await f.arrayBuffer()), dv = new DataView(buf.buffer), i, eocd = -1, out = {};
    for (i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw userErr('That does not look like a valid ' + what + ' file.');
    var n = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true), dec = new TextDecoder();
    for (i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el2 = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      var name = dec.decode(buf.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + el2 + cl;
      if (!want(name)) continue;
      var ds = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), raw = buf.subarray(ds, ds + csz);
      if (meth === 0) out[name] = dec.decode(raw);
      else if (meth === 8) out[name] = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    return out;
  }
  var unxml = function (x) { return String(x).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); };
  async function docxText(f) {
    var z = await zipTexts(f, function (nm) { return nm === 'word/document.xml'; }, 'Word'), xml = z['word/document.xml'];
    if (!xml) throw userErr('Could not find any text in that Word file.');
    return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>/g, '\n').replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
  }
  // Excel (.xlsx): every sheet as tab-separated lines, with the sheet number as a heading
  async function xlsxText(f) {
    var z = await zipTexts(f, function (nm) { return nm === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(nm); }, 'Excel');
    var shared = [], m, re = /<si[ >][\s\S]*?<\/si>/g, ss = z['xl/sharedStrings.xml'] || '';
    while ((m = re.exec(ss))) shared.push(unxml(m[0]));
    var names = Object.keys(z).filter(function (k) { return k !== 'xl/sharedStrings.xml'; }).sort(function (a, b) { return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10); }), out = [];
    names.forEach(function (nm, si) {
      var rows = [], rr = /<row[ >][\s\S]*?<\/row>/g, rm;
      while ((rm = rr.exec(z[nm]))) {
        var cells = [], cr = /<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
        while ((cm = cr.exec(rm[0]))) {
          var at = cm[1], body = cm[2] || '', ref = (/r="([A-Z]+)\d+"/.exec(at) || [])[1] || '', col = 0, t = (/t="(\w+)"/.exec(at) || [])[1], v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
          for (var q = 0; q < ref.length; q++) col = col * 26 + ref.charCodeAt(q) - 64;
          var val = t === 's' ? shared[+v] : t === 'inlineStr' ? unxml(body) : v == null ? '' : unxml(v);
          cells[Math.max(col - 1, 0)] = String(val == null ? '' : val).replace(/[\t\r\n]+/g, ' ');
        }
        var line = Array.apply(null, cells).join('\t').replace(/\t+$/, ''); if (line.trim()) rows.push(line);
      }
      if (rows.length) out.push('Sheet ' + (si + 1) + ':\n' + rows.join('\n'));
    });
    return out.join('\n\n').trim();
  }
  // PowerPoint (.pptx): the text of every slide in order, with the speaker notes under each slide
  async function pptxText(f) {
    var z = await zipTexts(f, function (nm) { return /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(nm); }, 'PowerPoint');
    var num = function (nm) { return parseInt(nm.replace(/^.*?(\d+)\.xml$/, '$1'), 10); };
    var para = function (xml) {
      return xml.replace(/<\/a:p>/g, '\n').replace(/<a:br\/>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
    };
    var slides = Object.keys(z).filter(function (k) { return /\/slides\//.test(k); }).sort(function (a, b) { return num(a) - num(b); }), out = [];
    slides.forEach(function (nm) {
      var n = num(nm), t = para(z[nm]), note = z['ppt/notesSlides/notesSlide' + n + '.xml'], nt = note ? para(note).replace(/^\d+$/gm, '').trim() : '';
      if (t || nt) out.push('Slide ' + n + ':\n' + t + (nt ? '\nSpeaker notes: ' + nt : ''));
    });
    return out.join('\n\n').trim();
  }
  // OpenDocument files (.odt, .odp, .ods): paragraphs, slides and table rows from content.xml
  async function odfText(f) {
    var z = await zipTexts(f, function (nm) { return nm === 'content.xml'; }, 'OpenDocument'), xml = z['content.xml'];
    if (!xml) throw userErr('Could not find any text in that file.');
    return unxml(xml.replace(/<\/text:(p|h)>/g, '\n').replace(/<text:tab\/>/g, ' ').replace(/<text:line-break\/>/g, '\n').replace(/<\/table:table-cell>/g, '\t').replace(/<\/table:table-row>/g, '\n'))
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  var rtfText = function (s) {
    return String(s).replace(/\\par[d]?\b/g, '\n').replace(/\\tab\b/g, ' ').replace(/\\'([0-9a-f]{2})/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/\{\\\*[^{}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  };
  var htmlText = function (s) {
    return unxml(String(s).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|div|h\d|li|tr|br)>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, '\t')).replace(/\n{3,}/g, '\n\n').trim();
  };
  async function docParts(f) {
    var n = (f.name || '').toLowerCase();
    if (/\.pdf$/.test(n)) {
      if (f.size > MAX_READ) throw userErr('That PDF is over 6 MB, so it cannot be read automatically. Export a smaller copy, or enter the details by hand.');
      return { pdfs: [f], images: [], text: '' };
    }
    if (/\.(png|jpe?g|webp|gif)$/.test(n)) return { pdfs: [], images: [f], text: '' };
    if (/\.docx$/.test(n)) {
      var t = await docxText(f);
      if (t.length < 40) throw userErr('That Word file has almost no text in it.');
      return { pdfs: [], images: [], text: t.slice(0, 30000) };
    }
    if (/\.xlsx$/.test(n)) {
      var xt = await xlsxText(f);
      if (xt.length < 20) throw userErr('That Excel file has almost no text or numbers in it.');
      return { pdfs: [], images: [], text: xt.slice(0, 30000) };
    }
    if (/\.pptx$/.test(n)) {
      var pt = await pptxText(f);
      if (pt.length < 20) throw userErr('That PowerPoint has almost no text in it (slides that are only pictures cannot be read). Export it as a PDF and upload that.');
      return { pdfs: [], images: [], text: pt.slice(0, 30000) };
    }
    if (/\.(odt|odp|ods)$/.test(n)) {
      var ot = await odfText(f);
      if (ot.length < 20) throw userErr('That file has almost no text in it.');
      return { pdfs: [], images: [], text: ot.slice(0, 30000) };
    }
    if (/\.rtf$/.test(n)) return { pdfs: [], images: [], text: rtfText(await f.text()).slice(0, 30000) };
    if (/\.html?$/.test(n)) return { pdfs: [], images: [], text: htmlText(await f.text()).slice(0, 30000) };
    if (/\.(txt|md|csv|tsv|json|xml)$/.test(n)) return { pdfs: [], images: [], text: (await f.text()).slice(0, 30000) };
    if (/\.(doc|xls|ppt)$/.test(n)) throw userErr('Old .doc, .xls and .ppt files cannot be read automatically. Save it as .docx, .xlsx, .pptx or PDF and upload that (it is still attached).');
    throw userErr('This file type cannot be read automatically (it is still attached). Upload a PDF, Word, Excel, PowerPoint, photo or text file, or enter the details by hand.');
  }
  var PROMPTS = {
    proposal: 'You read a consulting proposal that GoXL Consulting Solutions (Vadodara) prepared for a prospective client. Return ONLY valid JSON, no commentary:\n' +
      '{"company":string,"founder":string,"city":string,"title":string,"valueExGst":number,"dateSent":string,"advancePct":number,"duration":string,"summary":string}\n' +
      'Rules: company is the CLIENT the proposal is addressed to, never GoXL. founder is the client\'s contact person. valueExGst is the total fee excluding GST as a plain number of rupees ("Rs 3,00,000 plus GST" is 300000; "5 lakh" is 500000; if only a GST-inclusive total is given, divide by 1.18 and round). dateSent is the proposal date as YYYY-MM-DD. advancePct is the share (0 to 100) payable at kickoff, on signing or as an advance, else 0. duration is the length of the engagement, such as "180 days". summary is 2 to 3 plain sentences: who the client is, what GoXL will do, the fee and the key terms. Use ONLY facts stated in the document. If a field is not stated, use "" or 0. Never guess.',
    contract: 'You read a service agreement between GoXL Consulting Solutions (Vadodara) and a client. Return ONLY valid JSON, no commentary:\n' +
      '{"company":string,"founder":string,"city":string,"contractNo":string,"startDate":string,"endDate":string,"valueExGst":number,"signedOn":string,"advancePct":number,"summary":string}\n' +
      'Rules: company is the CLIENT, never GoXL. founder is the person representing the client. contractNo is the agreement or reference number printed on it. startDate and endDate are the term as YYYY-MM-DD (if only a duration is given, add it to the start date). valueExGst is the total fee excluding GST as a plain number of rupees (if only a GST-inclusive total is given, divide by 1.18 and round). signedOn is the date the agreement was signed as YYYY-MM-DD, only if the document shows it was signed or dated by signing, else "". advancePct is the share (0 to 100) payable on signing or as an advance, else 0. summary is 2 to 3 plain sentences: parties, what is delivered, term, fee and payment terms. Use ONLY facts stated in the document. If a field is not stated, use "" or 0. Never guess.'
  };
  var num = function (x) { var n = Number(String(x == null ? '' : x).replace(/[^\d.]/g, '')); return isFinite(n) ? n : 0; };
  var iso = function (s) { s = String(s || '').trim(); return validISO(s) && +s.slice(0, 4) >= 2000 && +s.slice(0, 4) <= 2100 ? s : ''; };
  var norm = function (s) { return String(s || '').toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|the|and|co|company|inc)\b/g, '').replace(/[^a-z0-9]/g, ''); };
  // is this name one we already have: a client first, then a lead that has no client yet
  function findParty(name) {
    var n = norm(name); if (n.length < 3) return null;
    var same = function (x) { var m = norm(x); return m && (m === n || (Math.min(m.length, n.length) >= 5 && (m.indexOf(n) >= 0 || n.indexOf(m) >= 0))); };
    var c = DB.clients.filter(function (x) { return same(x.name); })[0];
    if (c) return { type: 'C', id: c.id, name: c.name };
    var l = DB.leads.filter(function (x) { return !x.cid && same(x.company); })[0];
    return l ? { type: 'L', id: l.id, name: l.company } : null;
  }
  function setVal(id, v) { var e = el(id); if (e && v !== '' && v != null && v !== 0) { e.value = v; return true; } return false; }

  async function extractFrom(kind, f) {
    var seq = ++xseq, say = function (t, cls) { var s = el('xs'); if (s) { s.className = 'sm ' + (cls || 'faint'); s.textContent = t; } };
    if (!f) { say(''); return; }
    say('Reading ' + f.name + '…');
    try {
      var parts = await docParts(f);
      var r = await aiJSON(PROMPTS[kind] + (parts.text ? '\n\nDOCUMENT TEXT:\n' + parts.text : '\n\nThe document is attached.'), 'extract', { pdfs: parts.pdfs, images: parts.images, maxTokens: 2000 });
      if (seq !== xseq || !el('xs')) return;                       // another file was chosen, or the window was closed
      var got = kind === 'proposal' ? fillProposal(r || {}, f) : fillContract(r || {}, f);
      var xsm = el('xsum'), sm = String((r || {}).summary || '').trim();
      if (xsm) { xsm.style.display = sm ? '' : 'none'; xsm.innerHTML = sm ? '<b class="sm">Summary of the ' + (kind === 'proposal' ? 'proposal' : 'agreement') + '</b><p class="sm" style="margin:4px 0 0">' + esc(sm.slice(0, 1500)) + '</p>' : ''; }
      say(got.length ? 'Filled in from ' + f.name + ': ' + got.join(', ') + '. Check each one before you save.' : 'Read ' + f.name + ' but found nothing to fill in. Enter the details by hand.', got.length ? '' : 'faint');
    } catch (e) {
      if (seq !== xseq || !el('xs')) return;
      say(e && e.user ? e.message : e && e.message === 'na' ? (window.GX_DEMO ? 'Reading documents needs GoXL Intelligence, which is not connected in demo mode. The file is attached; enter the details by hand.' : 'GoXL Intelligence is not available right now. The file is attached; enter the details by hand.') : aiErr(e) + ' The file is still attached; enter the details by hand.', 'od');
    }
  }
  function fillProposal(r, f) {
    var got = [], company = String(r.company || '').trim().slice(0, 120);
    if (company) {
      var m = findParty(company), sel = el('pl');
      if (m) { sel.value = m.type + ':' + m.id; got.push('client (' + m.name + ')'); }
      else {
        var o = el('plnewopt') || document.createElement('option');
        o.id = 'plnewopt'; o.value = 'N:' + company; o.textContent = 'New lead: ' + company; if (!o.parentNode) sel.insertBefore(o, sel.children[1] || null);
        sel.value = o.value; el('pnf').value = String(r.founder || '').slice(0, 80); el('pnc').value = String(r.city || '').slice(0, 60); got.push('new lead (' + company + ')');
      }
    }
    if (!val('pn').trim() || /^Proposal for /.test(val('pn'))) { var t = String(r.title || '').trim() || (company ? 'Proposal for ' + company : ''); if (setVal('pn', t.slice(0, 120))) got.push('name'); }
    var v = num(r.valueExGst); if (v > 0 && setVal('pv', Math.round(v))) got.push('value');
    var d = iso(r.dateSent); if (d && setVal('pd', d)) got.push('date');
    var ap = num(r.advancePct); if (ap > 0 && ap <= 100 && setVal('padv', ap)) got.push('advance %');
    if (String(r.summary || '').trim() && !val('pnt').trim()) { el('pnt').value = String(r.summary).trim().slice(0, 1500) + (r.duration ? '\nDuration: ' + String(r.duration).slice(0, 60) : ''); got.push('notes'); }
    if (!val('pfn').trim()) el('pfn').value = f.name;
    return got;
  }
  function fillContract(r, f) {
    var got = [], company = String(r.company || '').trim().slice(0, 120);
    if (company && !el('kc').value) {
      var m = findParty(company);
      if (m && m.type === 'C') { el('kc').value = m.id; got.push('client (' + m.name + ')'); }
      else {
        setVal('kn', m ? m.name : company); got.push(m ? 'lead (' + m.name + ')' : 'new lead (' + company + ')');
        if (m && m.type === 'L') { el('klead').value = m.id; var pp = props().filter(function (p) { return p.lead === m.id; })[0]; if (pp && !el('kprop').value) el('kprop').value = pp.id; }
        if (setVal('kf', String(r.founder || '').slice(0, 80))) got.push('contact');
        if (setVal('kcity', String(r.city || '').slice(0, 60))) got.push('city');
      }
    }
    var no = String(r.contractNo || '').trim().slice(0, 60);
    if (no && !conts().some(function (x) { return x.no === no; }) && setVal('kno', no)) got.push('contract number');
    var s = iso(r.startDate), e = iso(r.endDate);
    if (s && setVal('ks', s)) got.push('start'); if (e && setVal('ke', e)) got.push('end');
    var v = num(r.valueExGst); if (v > 0 && setVal('kv', Math.round(v))) got.push('value');
    var ap = num(r.advancePct); if (ap > 0 && ap <= 100 && setVal('kadvp', ap)) got.push('advance %');
    var sg = iso(r.signedOn);
    if (sg && el('kst') && el('kst').value !== 'Signed') { el('kst').value = 'Signed'; got.push('status Signed (the document shows a signing date, check this)'); }
    if (String(r.summary || '').trim() && el('ksum') && !val('ksum').trim()) { el('ksum').value = String(r.summary).trim().slice(0, 1500); got.push('summary'); }
    if (!val('kfile').trim()) el('kfile').value = f.name;
    return got;
  }
  function uploadBlock(id, what) {
    return '<div class="card" style="background:#F4FBF7;margin-bottom:10px"><b class="sm">Upload the ' + what + '</b>' +
      '<p class="muted sm" style="margin:4px 0 8px">Choose the file and GoXL Intelligence reads it and fills in the details below. It is also attached to this record. PDF, Word, Excel, PowerPoint, photo or text file.</p>' +
      '<input id="' + id + '" type="file" accept=".pdf,.docx,.pptx,.xlsx,.odt,.odp,.ods,.rtf,.html,.htm,.csv,.tsv,.txt,.md,.json,.png,.jpg,.jpeg,.webp,.gif,.doc,.xls,.ppt"><div id="xs" class="sm faint" style="margin-top:6px"></div><div id="xsum" style="display:none;margin-top:8px;background:#fff;border:1px solid #CFE8D9;border-radius:8px;padding:8px 10px"></div></div>';
  }
  function wireUpload(id, kind) {
    var inp = el(id); if (!inp) return;
    inp.onchange = function () { extractFrom(kind, inp.files[0]); };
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
      '<label class="f">Business<select id="lbiz">' + o(['GoXL Consulting', 'GoXL Tech'], l ? (l.biz || 'GoXL Consulting') : (S.crmBiz || 'GoXL Consulting')) + '</select></label>' +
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
    return { company: company, biz: val('lbiz') || 'GoXL Consulting', city: val('lci').trim(), founder: val('lf').trim(), src: val('lsrc') || 'Manual', owner: val('lown') || ME_NAME(), next: nx, notes: val('ln2') };
  }

  ACT.newLead = function () {
    if (denied('crm')) return;
    modal('<h2>New lead</h2>' + leadForm(null) + '<div class="row"><button class="btn pri" data-a="saveLead">Save lead</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.saveLead = function () {
    if (denied('crm')) return;
    var d = readLead(); if (!d) return;
    DB.leads.unshift({ id: freshId('L-', DB.leads), company: d.company, biz: d.biz, city: d.city, founder: d.founder, stage: 'New lead', src: d.src, owner: d.owner, next: d.next, notes: d.notes });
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
    var ks = contractsOfLead(l), rk = ks.filter(ready)[0];
    modal('<h2>' + esc(l.company) + '</h2>' + trail(l) + leadForm(l) +
      '<div class="row"><button class="btn pri" data-a="saveLeadStage" data-v="' + esc(id) + '">Save</button>' +
      (l.cid ? '<button class="btn" data-a="openClient" data-v="' + esc(l.cid) + '">Open client workspace</button>' : '<button class="btn acc" data-a="convertLead" data-v="' + esc(id) + '">Create project code</button>') +
      '<button class="btn" data-a="leadProposal" data-v="' + esc(id) + '">Create proposal</button>' +
      (l.cid ? '' : '<button class="btn" data-a="leadContract" data-v="' + esc(id) + '">Add contract</button>') +
      '<button class="btn ghost" data-a="delLead" data-v="' + esc(id) + '">Delete</button><button class="btn" data-a="closeM">Close</button></div>' +
      '<p class="faint sm" style="margin-top:12px">' + (l.cid ? 'This company is a client now.' : rk ? 'The contract is signed and the advance is in. Create the project code to open the client workspace.' : 'This stays a lead until a contract is signed and the advance is received. Then you can create the project code. ' + esc(ks.length ? missingFor(l) : '')) + '</p>', true);
  };
  ACT.saveLeadStage = function (id) {
    if (denied('crm')) return;
    var l = DB.leads.filter(function (x) { return x.id === id; })[0]; if (!l) { toast('That lead no longer exists'); closeM(); render(); return; }
    var d = readLead(); if (!d) return;
    l.company = d.company; l.biz = d.biz; l.city = d.city; l.founder = d.founder; l.src = d.src; l.owner = d.owner; l.next = d.next; l.notes = d.notes;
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
  // "Create project code": only after the contract is signed and the advance is in. Until then the company stays a lead.
  ACT.convertLead = function (id) {
    var l = DB.leads.filter(function (x) { return x.id === id; })[0]; if (!l) { toast('That lead no longer exists'); return; }
    if (l.cid && C(l.cid)) { go('clients', { cid: l.cid, tab: 'overview' }); return; }
    if (denied('crm') || denied('contracts') || denied('clients')) return;
    var k = contractsOfLead(l).filter(ready)[0];
    if (!k) { toast('No project code yet. ' + missingFor(l)); return; }
    activate(k);
  };
  ACT.leadProposal = function (id) { if (denied('proposals')) return; openProposal(null, { lead: id }); };
  ACT.leadContract = function (id) {
    if (denied('contracts')) return;
    var l = DB.leads.filter(function (x) { return x.id === id; })[0]; if (!l) return;
    var pr = props().filter(function (p) { return p.lead === l.id; }).slice(-1)[0];
    openContract(null, { lead: l.id, pid: pr ? pr.id : '', name: l.company, founder: l.founder, city: l.city, value: pr ? pr.value : '', file: '', advPct: pr ? pr.advPct : '' });
  };
  ACT.contActivate = function (id) {
    if (denied('contracts') || denied('clients')) return;
    var k = findK(id); if (!k) { toast('That contract no longer exists'); return; }
    activate(k);
  };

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
    var right = ed ? '<div class="row"><button class="btn" data-a="propNew">+ New proposal</button><button class="btn pri" data-a="propNew" data-v="upload">Upload proposal</button><button class="btn" data-a="intake">Build project plan</button></div>' : '';
    return hd('Proposals', 'Meet the client, then send a proposal. Upload it and GoXL Intelligence fills in the details. The company stays a lead until the contract is signed and the advance is received.', right) +
      '<div class="card" style="margin-bottom:14px"><h3>How it works</h3><div class="grid g4"><div><b>1. Meet and propose</b><p class="muted sm">After the meeting, upload the proposal. The details are read from it. Set it to Sent.</p></div><div><b>2. Finalise</b><p class="muted sm">Agree changes with the client; move it to Negotiating, then Accepted.</p></div><div><b>3. Contract and advance</b><p class="muted sm">Create the contract from the proposal. Mark it signed and record the advance received.</p></div><div><b>4. Project code</b><p class="muted sm">Then create the project code. Build the project plan from the proposal.</p></div></div></div>' +
      (L.length ? '<div class="row" style="margin-bottom:10px">' + counts + '</div>' : '') +
      (L.length ? '<div class="card tw"><table><thead><tr><th>Proposal</th><th>Client / lead</th><th>Value (excl. GST)</th><th>Status</th><th>Sent</th><th>File</th></tr></thead><tbody>' +
        L.map(function (p) {
          return '<tr class="click" data-a="propOpen" data-v="' + esc(p.id) + '"><td><b>' + esc(p.name) + '</b><div class="faint sm">' + esc(p.id) + '</div></td><td>' + targetName(p) + '</td><td class="tnum">' + inr(+p.value || 0) + '</td><td>' + pill(p.status || 'Draft', pCol(p.status)) + '</td><td>' + fdate(p.sent) + '</td><td class="sm">' + (esc(p.file) || '<span class="faint">not uploaded</span>') + (p.imported ? ' ' + pill('plan imported', 'g') : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="card empty"><b style="color:var(--g1)">No proposals yet</b><p>' + (ed ? 'Use Upload proposal to add one you have prepared and let the details fill in, or New proposal to type it in.' : 'Nothing has been added yet.') + '</p></div>');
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
    modal('<h2>' + (p ? esc(p.name) : 'New proposal') + '</h2>' + (ed ? uploadBlock('pf', 'proposal') : '') +
      '<label class="f">Proposal name<input id="pn"' + dis + ' value="' + esc(d.name) + '" placeholder="e.g. Growth plan for Aspire Packaging"></label>' +
      '<div class="grid g2"><label class="f">Client or lead<select id="pl"' + dis + '>' + linkOptions(sel) + '</select></label>' +
      '<label class="f">Value excl. GST (₹)<input id="pv" type="number" min="0"' + dis + ' value="' + esc(d.value) + '"></label>' +
      '<label class="f">Status<select id="ps"' + dis + '>' + P_STATUS.map(function (s) { return '<option' + (s === (d.status || 'Draft') ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Date sent<input id="pd" type="date"' + dis + ' value="' + esc(d.sent || '') + '"></label></div>' +
      '<div class="grid g2"><label class="f">Advance on signing (%)<input id="padv" type="number" min="0" max="100"' + dis + ' value="' + esc(d.advPct || '') + '" placeholder="e.g. 40"></label><label class="f">File name<input id="pfn"' + dis + ' value="' + esc(d.file || '') + '" placeholder="Proposal.pdf"></label></div>' +
      '<input type="hidden" id="pnf"><input type="hidden" id="pnc">' +
      (d.path ? '<div class="row" style="margin-bottom:8px"><button class="btn sm" data-a="fileOpen" data-v="' + esc(d.path) + '">Open the attached file</button></div>' : '') +
      '<label class="f">Notes<textarea id="pnt"' + dis + '>' + esc(d.notes || '') + '</textarea></label>' +
      '<div class="row">' + (ed ? '<button class="btn pri" data-a="propSave" data-v="' + esc(p ? p.id : '') + '">' + (p ? 'Save changes' : 'Add proposal') + '</button>' : '') +
      (p && canEdit('contracts') ? '<button class="btn acc" data-a="propContract" data-v="' + esc(p.id) + '">Create contract</button>' : '') +
      (c ? '<button class="btn" data-a="openClient" data-v="' + esc(c.id) + '">Open client</button>' : '') +
      (p && ed ? '<button class="btn ghost" data-a="propDel" data-v="' + esc(p.id) + '">Delete</button>' : '') + '<button class="btn" data-a="closeM">Close</button></div>', true);
    wireUpload('pf', 'proposal');
  }
  ACT.propNew = function (v) { if (denied('proposals')) return; openProposal(null); if (v === 'upload' && el('pf')) el('pf').focus(); };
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
    var adv = val('padv') === '' ? 0 : Number(val('padv'));
    if (!isFinite(adv) || adv < 0 || adv > 100) { toast('Enter the advance as a percentage from 0 to 100'); return; }
    var cid = '', lid = '', fresh = null;
    if (link.indexOf('C:') === 0 && C(link.slice(2))) cid = link.slice(2);
    else if (link.indexOf('L:') === 0) lid = link.slice(2);
    else if (link.indexOf('N:') === 0 && link.length > 2) {
      // a company read from the uploaded proposal that is not in CRM yet: it becomes a lead
      fresh = { id: freshId('L-', DB.leads), company: link.slice(2).trim().slice(0, 120), city: val('pnc'), founder: val('pnf'), stage: 'Proposal preparation', src: 'Manual', owner: ME_NAME(), next: plusDays(3), notes: 'Added from the proposal "' + name + '".' };
      lid = fresh.id;
    }
    var lead = fresh || (lid ? DB.leads.filter(function (l) { return l.id === lid; })[0] : null);
    if (lead && lead.cid && C(lead.cid)) { cid = lead.cid; }
    var c = cid ? C(cid) : null;
    var fileName = val('pfn').trim(), path = p ? p.path || '' : '';
    var f = el('pf') && el('pf').files[0];
    if (f) {
      // with a client the file goes in its folder; before that (a lead) it goes in the shared sales folder
      busy = true; toast('Uploading…');
      try {
        path = await GXFiles.put(c ? c.id : '_sales', f); fileName = f.name;
        if (c) c.docs.unshift({ name: f.name, kind: 'Proposal', by: 'GoXL', date: TODAY_ISO, size: f.size, shared: false, path: path });
      } catch (e) {
        busy = false;
        if (c) { toast('Upload failed: ' + (e.message || e)); return; }
        fileName = fileName || f.name; toast('Saved without the file itself (' + (e.message || e) + '). The file name is kept.');
      }
      busy = false;
    }
    if (id && !findP(id)) { toast('That proposal was deleted while you were editing'); closeM(); render(); return; }
    var rec = p || { id: freshId('P-', props()) };
    Object.assign(rec, { cid: cid || undefined, lead: (lead ? lead.id : '') || (cid ? (leadOf({ cid: cid }) || {}).id : '') || '', name: name, value: v, status: st, sent: sent, file: fileName, path: path || undefined, notes: val('pnt'), advPct: adv || undefined });
    if (fresh) DB.leads.unshift(fresh);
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
    openContract(null, { lead: lead ? lead.id : '', pid: p.id, cid: c ? c.id : '', name: c ? '' : (lead ? lead.company : ''), founder: lead ? lead.founder : '', city: lead ? lead.city : '', value: p.value, file: p.file, advPct: p.advPct });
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
    var rdy = L.filter(ready).length, waiting = L.filter(function (k) { return !k.cid && k.lead && k.status === 'Signed' && !advOf(k).received; }).length;
    var right = ed ? '<div class="row"><button class="btn" data-a="addContract">+ Add contract</button><button class="btn pri" data-a="addContract" data-v="upload">Upload agreement</button></div>' : '';
    return hd('Contracts', 'Agreements with clients. Sign the contract and record the advance, then create the project code. Until then the company is still a lead.', right) +
      (L.length ? '<div class="row" style="margin-bottom:10px">' + pill('Signed ' + signed.length + ' · ' + inr(sv), 'g') + ' ' + pill('Draft ' + L.filter(function (k) { return k.status === 'Draft'; }).length) + ' ' + pill('Sent ' + L.filter(function (k) { return k.status === 'Sent'; }).length, 'b') + (waiting ? ' ' + pill(waiting + ' awaiting advance', 'a') : '') + (rdy ? ' ' + pill(rdy + ' ready for project code', 'g') : '') + (soon ? ' ' + pill(soon + ' ending within 30 days', 'a') : '') + '</div>' : '') +
      (L.length ? '<div class="card tw"><table><thead><tr><th>Contract</th><th>Client / lead</th><th>Status</th><th>Start</th><th>End</th><th>Value (excl. GST)</th><th>Advance</th><th>Payment milestones</th><th>File</th></tr></thead><tbody>' +
        L.map(function (k) {
          var c = C(k.cid), ss = shownStatus(k), ld = k.lead && DB.leads.filter(function (x) { return x.id === k.lead; })[0], a = advOf(k);
          var who = c ? esc(c.name) + '<div class="faint sm">' + esc(c.code) + '</div>' : ld ? 'Lead: ' + esc(ld.company) + '<div class="faint sm">no project code yet</div>' : '<span class="faint">Client removed</span>';
          var advCell = a.received ? pill('Received ' + inr(a.amount), 'g') : (!c && k.status === 'Signed') ? pill('Awaiting advance', 'a') : '<span class="faint">–</span>';
          return '<tr class="click" data-a="contOpen" data-v="' + esc(k.id) + '"><td><b>' + esc(k.no) + '</b><div class="faint sm">' + esc(k.version || '') + '</div></td><td>' + who + '</td><td>' + pill(ss, ss === 'Ended' ? 'a' : kCol(k.status)) + '</td><td>' + fdate(k.start) + '</td><td>' + fdate(k.end) + '</td><td class="tnum">' + (contractValue(k, c) ? inr(contractValue(k, c)) : '–') + '</td><td>' + advCell + '</td><td class="sm">' + (c ? (c.invoices || []).map(function (i) { return i.pct + '% ' + inr(i.base); }).join(' · ') : '') + '</td><td class="sm">' + esc(k.file) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="card empty"><b style="color:var(--g1)">No contracts yet</b><p>' + (ed ? 'Use Upload agreement to add one and let the details fill in, or create one from an accepted proposal.' : 'Nothing has been added yet.') + '</p></div>');
  };

  function leadById(id) { return id ? DB.leads.filter(function (l) { return l.id === id; })[0] : null; }

  // One form for both adding and editing a contract. Field ids are kept from the first version.
  function openContract(id, pre) {
    var k = id ? findK(id) : null;
    if (id && !k) { toast('That contract no longer exists'); return; }
    var ed = canEdit('contracts'), pr = pre || {};
    var c = k ? C(k.cid) : pr.cid ? C(pr.cid) : null;
    var ld = k ? leadById(k.lead) : leadById(pr.lead);
    var a = advOf(k), start = k ? k.start : TODAY_ISO;
    var dis = ed ? '' : ' disabled';
    var head = k ? '<h2>' + esc(k.no) + ' ' + pill(shownStatus(k), shownStatus(k) === 'Ended' ? 'a' : kCol(k.status)) + '</h2>' +
        (c ? '<p class="muted sm">' + esc(c.name) + ' · project code ' + esc(c.code) + '</p>' : ld ? '<p class="muted sm">Lead: ' + esc(ld.company) + ' · no project code yet</p>' : '<p class="od sm">The client of this contract was removed.</p>')
      : '<h2>Add contract</h2><p class="muted sm">Upload the agreement and the details fill in. The company stays a lead until the contract is signed and the advance is received; then you create the project code.</p>';
    var clientBlock = k ? '' :
      '<input type="hidden" id="klead" value="' + esc(pr.lead || '') + '"><input type="hidden" id="kprop" value="' + esc(pr.pid || '') + '">' +
      '<div class="grid g2"><label class="f">Existing client<select id="kc"><option value="">Not a client yet (lead)</option>' + DB.clients.map(function (x) { return '<option value="' + esc(x.id) + '"' + (c && c.id === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label><label class="f">Company name (lead)<input id="kn" value="' + esc(pr.name || '') + '" placeholder="e.g. Blissnack"></label>' +
      '<label class="f">Founder / contact<input id="kf" value="' + esc(pr.founder || '') + '"></label><label class="f">City<input id="kcity" value="' + esc(pr.city || 'Vadodara') + '"></label></div>';
    var sign = k && ed && k.status !== 'Signed' ? '<button class="btn acc" data-a="contSign" data-v="' + esc(k.id) + '">Mark as signed</button>' : '';
    var code = k && !k.cid && ready(k) && canEdit('clients') ? '<button class="btn acc" data-a="contActivate" data-v="' + esc(k.id) + '">Create project code</button>' : '';
    modal(head + (ed ? uploadBlock('kf2', 'agreement') : '') + clientBlock +
      '<div class="grid g2"><label class="f">Contract number<input id="kno"' + dis + ' value="' + esc(k ? k.no : suggestNo(start)) + '" placeholder="GoXL/2026-27/001"></label>' +
      '<label class="f">Status<select id="kst"' + dis + '>' + K_STATUS.map(function (s) { return '<option' + (s === (k ? k.status : 'Draft') ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Start date<input id="ks" type="date"' + dis + ' value="' + esc(start) + '"></label><label class="f">End date<input id="ke" type="date"' + dis + ' value="' + esc(k ? k.end || '' : '') + '"></label>' +
      '<label class="f">Value excl. GST (₹)<input id="kv" type="number" min="0"' + dis + ' value="' + esc(k ? (k.value == null ? '' : k.value) : (pr.value || '')) + '" placeholder="0"></label>' +
      '<label class="f">Version<input id="kver"' + dis + ' value="' + esc(k ? k.version || 'v1' : 'v1') + '"></label>' +
      '<label class="f">Contract file name (optional)<input id="kfile"' + dis + ' value="' + esc(k ? (k.file === 'Entered by hand' ? '' : k.file || '') : pr.file || '') + '" placeholder="Agreement.pdf"></label></div>' +
      '<label class="f">Summary of the agreement<textarea id="ksum"' + dis + ' placeholder="Filled in when you upload the agreement, or write your own">' + esc(k ? k.summary || '' : '') + '</textarea></label>' +
      '<h4 style="margin:8px 0 4px">Advance</h4><p class="muted sm" style="margin:0 0 6px">The project code can be created once the contract is Signed and the advance is received.</p>' +
      '<div class="grid g2"><label class="f">Advance on signing (%)<input id="kadvp" type="number" min="0" max="100"' + dis + ' value="' + esc(k ? (a.pct || '') : (pr.advPct || '')) + '" placeholder="e.g. 40"></label>' +
      '<label class="f">Advance received (₹, incl. GST)<input id="kadva" type="number" min="0"' + dis + ' value="' + esc(a.amount || '') + '" placeholder="0 until it arrives"></label>' +
      '<label class="f">Received on<input id="kadvd" type="date"' + dis + ' value="' + esc(a.on) + '"></label><label class="f">Payment reference<input id="kadvr"' + dis + ' value="' + esc(a.ref) + '" placeholder="UTR or cheque no."></label></div>' +
      (k && k.signedOn ? '<p class="sm faint">Signed on ' + fdate(k.signedOn) + '.</p>' : '') +
      (k && !k.cid && k.status === 'Signed' && !a.received ? '<p class="sm" style="color:var(--amber,#B45309)">Signed. Waiting for the advance: enter the amount and date above and save.</p>' : '') +
      (k && k.path ? '<div class="row" style="margin-bottom:8px"><button class="btn sm" data-a="fileOpen" data-v="' + esc(k.path) + '">Open the attached file</button></div>' : '') +
      '<div class="row">' + (ed ? '<button class="btn pri" data-a="saveContract" data-v="' + esc(k ? k.id : '') + '">' + (k ? 'Save changes' : 'Save contract') + '</button>' : '') + sign + code +
      (k && (c || ld) ? '<button class="btn" data-a="contAgreement" data-v="' + esc(k.id) + '">Print draft agreement</button>' : '') + (c ? '<button class="btn" data-a="openClient" data-v="' + esc(c.id) + '">Open client</button>' : '') +
      (k && ed ? '<button class="btn ghost" data-a="contDel" data-v="' + esc(k.id) + '">Delete</button>' : '') + '<button class="btn" data-a="closeM">' + (ed ? 'Cancel' : 'Close') + '</button></div>', true);
    wireUpload('kf2', 'contract');
  }
  ACT.addContract = function (v) { if (denied('contracts')) return; openContract(null); if (v === 'upload' && el('kf2')) el('kf2').focus(); };
  ACT.contOpen = function (id) { openContract(id); };

  function syncLeadFor(k, c) {
    var lead = leadById(k.lead) || (c ? leadOf({ cid: c.id }) : null);
    if (k.status === 'Sent') advance(lead, 'Contract sent');
    else if (k.status === 'Signed') advance(lead, 'Contract signed');
  }
  function readAdv() {
    var p = val('kadvp') === '' ? 0 : Number(val('kadvp')), a = val('kadva') === '' ? 0 : Number(val('kadva')), d = val('kadvd');
    if (!isFinite(p) || p < 0 || p > 100) { toast('Enter the advance as a percentage from 0 to 100'); return null; }
    if (!isFinite(a) || a < 0) { toast('Enter the advance received as an amount, 0 or more'); return null; }
    if (a > 0 && !validISO(d)) { toast('Enter the date the advance was received'); return null; }
    if (d && !(a > 0)) { toast('Enter the amount of the advance received'); return null; }
    return (p || a) ? { pct: p || undefined, amount: a || undefined, on: a ? d : undefined, ref: val('kadvr').trim() || undefined } : undefined;
  }

  ACT.saveContract = async function (id) {
    if (denied('contracts') || busy) return;
    var k = id ? findK(id) : null;
    if (id && !k) { toast('That contract no longer exists'); closeM(); render(); return; }
    var c = k ? C(k.cid) : C(val('kc'));
    var nn = val('kn').trim(), no = val('kno').trim(), st = val('kst'), sd = val('ks'), en = val('ke'), vr = val('kver').trim() || 'v1';
    var vv = val('kv') === '' ? 0 : Number(val('kv'));
    var lead = k ? leadById(k.lead) : leadById(val('klead'));
    if (!k && !c && !nn && !lead) { toast('Pick a client or type the company name'); return; }
    if (!no) { toast('Enter the contract number'); return; }
    if (!isFinite(vv) || vv < 0) { toast('Enter the value as a number, 0 or more'); return; }
    if (!validISO(sd) || !validISO(en) || en < sd) { toast('Enter a start date and an end date after it'); return; }
    if (conts().some(function (x) { return x.no === no && (!k || x.id !== k.id); })) { toast('That contract number is already used'); return; }
    var adv = readAdv(); if (adv === null) return;
    var fileName = val('kfile').trim(), path = k ? k.path || '' : '';
    var f = el('kf2') && el('kf2').files[0];
    // no client yet: the company is (or becomes) a lead and the contract hangs off the lead
    var fresh = null;
    if (!k && !c && !lead) {
      var m = findParty(nn);
      if (m && m.type === 'L') lead = leadById(m.id);
      else if (m && m.type === 'C') c = C(m.id);
      else { fresh = lead = { id: freshId('L-', DB.leads), company: nn.slice(0, 120), city: val('kcity').trim(), founder: val('kf').trim(), stage: 'Negotiation', src: 'Manual', owner: ME_NAME(), next: plusDays(3), notes: 'Added from contract ' + no + '.' }; }
    }
    if (f) {
      busy = true; toast('Uploading…');
      try {
        path = await GXFiles.put(c ? c.id : '_sales', f); fileName = f.name;
        if (c) c.docs.unshift({ name: f.name, kind: 'Contract', by: 'GoXL', date: TODAY_ISO, size: f.size, shared: false, path: path });
      } catch (e) {
        busy = false;
        if (c) { toast('Upload failed: ' + (e.message || e)); return; }
        fileName = fileName || f.name; toast('Saved without the file itself (' + (e.message || e) + '). The file name is kept.');
      }
      busy = false;
    }
    if (fresh) DB.leads.unshift(fresh);
    if (k) {
      if (!findK(k.id)) { toast('That contract was deleted while you were editing'); closeM(); render(); return; }
      var wasSigned = k.status === 'Signed';
      k.no = no; k.status = st; k.start = sd; k.end = en; k.version = vr; k.value = vv || undefined; k.file = fileName || k.file || 'Entered by hand'; k.adv = adv; k.summary = val('ksum').trim().slice(0, 1500) || undefined; if (path) k.path = path;
      if (st === 'Signed' && !k.signedOn) k.signedOn = TODAY_ISO;
      if (st !== 'Signed') k.signedOn = undefined;
      if (c) { c.contractNo = no; if (st === 'Signed' && !wasSigned) logA(c, 'Contract ' + no + ' signed.'); else logA(c, 'Contract ' + no + ' updated (' + st + ').'); }
    } else {
      k = { id: freshId('K-', conts()), cid: c ? c.id : undefined, lead: lead ? lead.id : undefined, no: no, status: st, start: sd, end: en, file: fileName || 'Entered by hand', version: vr, value: vv || undefined, adv: adv, summary: val('ksum').trim().slice(0, 1500) || undefined };
      if (path) k.path = path;
      if (st === 'Signed') k.signedOn = TODAY_ISO;
      conts().push(k);
      if (c) { c.contractNo = no; if (vv && !c.value) c.value = vv; logA(c, 'Contract ' + no + ' recorded.'); }
      var pp = val('kprop') && findP(val('kprop')); if (pp && !pp.lead && lead) pp.lead = lead.id;
    }
    syncLeadFor(k, c);
    save(); closeM();
    if (S.page !== 'contracts') go('contracts'); else render();
    toast(id ? 'Contract updated' : k.cid ? 'Contract saved' : ready(k) ? 'Contract saved. It is signed and the advance is in: you can create the project code now.' : k.status === 'Signed' ? 'Contract saved. Record the advance to create the project code.' : 'Contract saved. The company stays a lead until the contract is signed and the advance is received.');
  };

  ACT.contSign = function (id) {
    if (denied('contracts')) return;
    var k = findK(id); if (!k) return;
    var c = C(k.cid);
    k.status = 'Signed'; k.signedOn = TODAY_ISO;
    if (c) { c.contractNo = k.no; logA(c, 'Contract ' + k.no + ' signed.'); }
    syncLeadFor(k, c);
    save(); closeM(); render();
    toast(!c && !advOf(k).received ? 'Contract marked as signed. Record the advance to create the project code.' : 'Contract marked as signed');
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
    var prop = props().filter(function (p) { return c._lead ? p.lead === c._lead : p.cid === c.id; })[0];
    var h = function (t) { return '<h3 style="margin:16px 0 6px;font:700 14px Montserrat,sans-serif;color:#1B4332">' + t + '</h3>'; };
    var scope = (c.stages && c.stages.length)
      ? '<p>GoXL will deliver the following programme of work' + (c.start ? ' starting on ' + fdate(c.start) : '') + ':</p><ol>' + c.stages.map(function (s) { return '<li><b>' + esc(s.name) + '</b>' + (s.tag ? ' (' + esc(s.tag) + ')' : '') + ', up to day ' + s.to + '</li>'; }).join('') + '</ol>' +
        ((c.deliverables || []).length ? '<p><b>Deliverables</b></p><ul>' + c.deliverables.map(function (d) { return '<li>' + esc(d.id) + ' ' + esc(d.name) + ' (day ' + d.due + ')</li>'; }).join('') + '</ul>' : '')
      : '<p>The scope of work is as set out in the accepted proposal' + (prop ? ' "' + esc(prop.name) + '"' : '') + ', which forms part of this agreement.</p>';
    var pay = (c.invoices && c.invoices.length)
      ? '<table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left">Milestone</th><th>Share</th><th style="text-align:right">Amount excl. GST</th></tr></thead><tbody>' + c.invoices.map(function (i) { return '<tr><td>' + esc(i.ms) + '</td><td style="text-align:center">' + i.pct + '%</td><td style="text-align:right">' + inr(i.base) + '</td></tr>'; }).join('') + '</tbody></table>'
      : '<p>' + (advOf(k).pct ? 'An advance of <b>' + advOf(k).pct + '%</b> of the fee is payable on signing. ' : '') + 'The remaining payment milestones will be agreed in writing and recorded in the invoices.</p>';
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
    var k = findK(id), c = k && C(k.cid), l = k && leadById(k.lead);
    if (!k || (!c && !l)) { toast('This contract has no client or lead to build the agreement from'); return; }
    // before the project code exists the agreement is built from the lead's details
    if (!c) c = { id: '', _lead: l.id, name: l.company, founder: l.founder, city: l.city, stages: [], deliverables: [], invoices: [], tasks: [], start: k.start };
    printDoc(agreementDoc(k, c));
  };
})();
