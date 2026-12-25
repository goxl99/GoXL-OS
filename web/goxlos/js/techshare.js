/* GoXL Tech sharing: documents sent for review, and view-only GoXL Tech leads for people who were given them.
 * The database decides who can read or answer what. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var sb = function () { return window.GXStore && GXStore.sb; };
  var S_ = { docs: [], replies: [], comments: [], leads: null };
  var mine = function () { return window.GX_ME && GX_ME.id; };
  var link = function (d) { return '<a href="#" data-a="tmOpen" data-v="' + esc(d.path) + '">' + esc(d.name) + '</a>'; };
  var actions = function (d) { return '<button class="btn sm" data-a="tmDownload" data-v="' + esc(d.path + '|' + d.name) + '">Download</button> <button class="btn sm" data-a="tdReply" data-v="' + d.id + '">Reply / suggest</button> '; };
  var thread = function (d) {
    return S_.comments.filter(function (c) { return String(c.doc_id) === String(d.id); }).map(function (c) {
      return '<div class="sm" style="margin-top:4px;white-space:pre-wrap"><b>' + esc(c.by_name || '') + '</b> <span class="faint">' + esc(day(c.at)) + '</span>: ' + esc(c.body) +
        (c.by_id === mine() ? ' <button class="btn sm ghost" data-a="tdDelComment" data-v="' + c.id + '">Delete</button>' : '') + '</div>';
    }).join('');
  };
  var day = function (iso) { return iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''; };
  var redraw = async function () { await load(); render(); };

  async function load() {
    var d = await sb().from('tech_docs').select('*');
    var r = await sb().from('tech_doc_replies').select('*');
    S_.docs = (d.data || []).slice().sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    S_.replies = r.data || [];
    var c = await sb().from('tech_doc_comments').select('*');
    S_.comments = (c.data || []).slice().sort(function (a, b) { return String(a.at || '').localeCompare(String(b.at || '')); });
    if (window.GX_ME && GX_ME.role === 'Tech Member') { var l = await sb().rpc('tech_leads'); S_.leads = l.data || null; }
  }
  var repliesTo = function (d) { return S_.replies.filter(function (r) { return String(r.doc_id) === String(d.id); }); };
  var myReply = function (d) { return repliesTo(d).filter(function (r) { return r.user_id === mine(); })[0]; };
  var forMe = function (d) { return d.by_id !== mine() && (!d.to_user || d.to_user === mine()); };
  var waiting = function () { return S_.docs.filter(function (d) { return forMe(d) && !myReply(d); }).length; };
  var answer = function (d) {
    var r = myReply(d);
    return (r ? '<span class="faint sm">You ' + (r.ok ? 'approved' : 'asked for changes') + '</span> ' : '') +
      '<button class="btn sm ' + (r ? '' : 'acc') + '" data-a="tdApprove" data-v="' + d.id + '">Approve</button> <button class="btn sm" data-a="tdChanges" data-v="' + d.id + '">Ask for changes</button>';
  };
  var about = function (d) { return 'From ' + esc(d.by_name || '') + ' · ' + esc(day(d.at)) + (d.note ? ' · ' + esc(d.note) : ''); };

  async function reply(id, ok, comment) {
    var r = await sb().rpc('tech_doc_reply', { p_doc: Number(id), p_ok: ok, p_comment: comment });
    if (r.error) { toast(r.error.message); return false; }
    toast(ok ? 'Approved' : 'Sent'); await redraw(); return true;
  }
  ACT.tdApprove = function (id) { reply(id, true, ''); };
  ACT.tdChanges = function (id) {
    modal('<h2>Ask for changes</h2><label class="f">What should change?<textarea id="td-c" rows="3" maxlength="2000"></textarea></label><div class="row"><button class="btn pri" data-a="tdSendChanges" data-v="' + id + '">Send</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tdSendChanges = async function (id) {
    var c = el('td-c').value.trim(); if (!c) { toast('Say what should change'); return; }
    if (await reply(id, false, c)) closeM();
  };

  ACT.tdReply = function (id) {
    modal('<h2>Reply or suggest</h2><label class="f">Your message<textarea id="td-m" rows="5" maxlength="2000"></textarea></label><div class="row"><button class="btn pri" data-a="tdSendReply" data-v="' + id + '">Send</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.tdSendReply = async function (id) {
    var text = el('td-m').value.trim(); if (!text) { toast('Write your reply first'); return; }
    var r = await sb().from('tech_doc_comments').insert({ doc_id: Number(id), body: text });
    if (r.error) { toast(r.error.message); return; }
    closeM(); toast('Sent'); await redraw();
  };
  ACT.tdDelComment = async function (id) {
    var r = await sb().from('tech_doc_comments').delete().eq('id', Number(id));
    if (r.error) { toast(r.error.message); return; }
    await redraw();
  };

  /* ---------- lead side: send and follow ---------- */
  var people = function () { return (DB.users || []).filter(function (u) { return ['Tech Member', 'Project Manager'].indexOf(u.role) >= 0 && u.status !== 'Disabled' && u.id !== mine(); }); };
  var nameOf = function (id) { var u = (DB.users || []).filter(function (x) { return x.id === id; })[0]; return u ? u.name : 'Someone'; };
  function leadCard() {
    var rows = S_.docs.map(function (d) {
      var got = repliesTo(d).map(function (r) { return '<div class="sm"><b>' + esc(nameOf(r.user_id)) + '</b>: ' + (r.ok ? 'Approved' : 'Changes asked') + (r.comment ? ' · ' + esc(r.comment) : '') + '</div>'; }).join('');
      return '<div style="flex-wrap:wrap"><div class="grow" style="min-width:240px"><div class="ttl">' + link(d) + '</div><div class="faint sm">To ' + esc(d.to_user ? nameOf(d.to_user) : 'the whole Tech team') + ' · ' + about(d) + '</div>' + (got || (thread(d) ? '' : '<div class="faint sm">No reply yet</div>')) + thread(d) + '</div>' +
        actions(d) + (forMe(d) ? answer(d) + ' ' : '') + '<button class="btn sm ghost" data-a="tdRemove" data-v="' + d.id + '">Remove</button></div>';
    }).join('');
    return '<div class="card" style="margin-bottom:14px"><h3>Documents for review <span class="sp"></span><button class="btn sm pri" data-a="tdNew">+ Upload for review</button></h3><div class="list">' + (rows || '<div class="empty">Nothing sent yet.</div>') + '</div></div>';
  }
  ACT.tdNew = function () {
    modal('<h2>Upload a document for review</h2><label class="f">Document<input type="file" id="td-f"></label><label class="f">Send to<select id="td-to"><option value="">Whole GoXL Tech team</option>' +
      people().map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') +
      '</select></label><label class="f">What should they check? (optional)<textarea id="td-n" rows="3" maxlength="1000"></textarea></label><div class="row"><button class="btn pri" data-a="tdSend">Send for review</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  var sending = false;
  ACT.tdSend = async function () {
    var f = el('td-f').files[0]; if (!f) { toast('Choose a document'); return; }
    if (sending) return; sending = true;
    var to = el('td-to').value || null, note = el('td-n').value.trim();
    try {
      toast('Uploading…');
      var path = await GXFiles.put('_tech/review', f);
      var r = await sb().from('tech_docs').insert({ path: path, name: f.name.slice(0, 200), note: note, to_user: to });
      if (r.error) throw r.error;
      closeM(); toast('Sent for review'); await redraw();
    } catch (x) { toast(x.message || 'Upload failed'); }
    sending = false;
  };
  ACT.tdRemove = async function (id) {
    var r = await sb().from('tech_docs').delete().eq('id', Number(id));
    if (r.error) { toast(r.error.message); return; }
    await redraw();
  };

  /* ---------- member side ---------- */
  function reviewTab() {
    var rows = S_.docs.filter(forMe).map(function (d) {
      return '<div style="flex-wrap:wrap"><div class="grow" style="min-width:240px"><div class="ttl">' + link(d) + '</div><div class="faint sm">' + about(d) + '</div>' + thread(d) + '</div>' + actions(d) + answer(d) + '</div>';
    }).join('');
    return hd('To review', 'Documents sent to you for review.') + '<div class="card"><div class="list">' + (rows || '<div class="empty">Nothing to review.</div>') + '</div></div>';
  }
  function leadsTab() {
    var rows = (S_.leads || []).map(function (l) {
      return '<tr><td><b>' + esc(l.company || '') + '</b><div class="faint sm">' + esc(l.city || '') + '</div></td><td>' + esc(l.founder || '') + '</td><td>' + esc(l.stage || '') + '</td><td>' + esc(l.owner || '') + '</td><td>' + (l.next ? esc(day(l.next)) : '–') + '</td><td class="sm">' + esc(l.notes || '') + '</td></tr>';
    }).join('');
    return hd('Tech leads', 'GoXL Tech leads. You can view them, not change them.') + '<div class="card tw"><table><thead><tr><th>Company</th><th>Founder</th><th>Stage</th><th>Owner</th><th>Next follow-up</th><th>Notes</th></tr></thead><tbody>' + (rows || '<tr><td colspan="6" class="empty">No GoXL Tech leads yet.</td></tr>') + '</tbody></table></div>';
  }
  function tabs() {
    var n = waiting();
    return [['review', 'To review' + (n ? ' (' + n + ')' : '')]].concat(S_.leads ? [['leads', 'Tech leads']] : []);
  }

  window.GXShare = { load: load, leadCard: leadCard, reviewTab: reviewTab, leadsTab: leadsTab, tabs: tabs };
})();
