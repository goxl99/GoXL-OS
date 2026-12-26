/* Project Lab: upload a project document (or describe the work); the project-lab function splits it into tasks and
 * assigns them by the skills written down for each person. Leads can edit skills and undo a split.
 * Loaded before team.js, which puts it in the GoXL Tech Hub menu. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var sb = function () { return window.GXStore && GXStore.sb; };
  var isLead = function () { return !!window.GX_ME && ['Super Admin', 'Founder / Director', 'Project Manager'].indexOf(GX_ME.role) >= 0; };
  var D = null, busy = false, draft = { name: '', text: '' };
  var day = function (at) { return at ? new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''; };

  async function load() {
    var runs = await sb().from('tech_lab').select('*').order('id', { ascending: false }).limit(20);
    if (runs.error) throw runs.error;
    var skills = isLead() ? await sb().from('tech_skills').select('*') : { data: [] };
    D = { runs: runs.data || [], skills: skills.data || [] };
  }
  function show() { D = null; load().then(function () { render(); }).catch(function (e) { toast(e.message || 'Could not load Project Lab'); }); }

  function form() {
    return '<div class="card ts-item"><input class="inp ts-wide" id="lb-n" maxlength="120" placeholder="Project name" value="' + esc(draft.name) + '">' +
      '<textarea class="inp ts-wide" id="lb-t" rows="4" placeholder="Describe the work, or upload the project document below">' + esc(draft.text) + '</textarea>' +
      '<div class="row"><input type="file" id="lb-f" accept=".pdf,.txt,.md"><span class="sp"></span><button class="btn pri" data-a="lbSplit"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Splitting…' : 'Split and assign') + '</button></div>' +
      '<p class="faint sm">PDF or text file, up to 6 MB. Tasks are assigned straight away. Viraj and Sumit can change or undo them.</p></div>';
  }
  function runs() {
    var rows = D.runs.map(function (r) {
      return '<tr><td><b>' + esc(r.name) + '</b>' + (r.file_name ? '<div class="faint sm">' + esc(r.file_name) + '</div>' : '') + '</td><td>' + esc(r.by_name) + ' · ' + day(r.at) + '</td><td class="tnum">' + (r.task_ids || []).length + '</td><td>' +
        (isLead() ? '<button class="btn sm ghost" data-a="lbUndo" data-v="' + r.id + '">Undo</button>' : '') + '</td></tr>';
    }).join('');
    return '<div class="card tw" style="margin-bottom:14px"><h3>Recent splits</h3><table><thead><tr><th>Project</th><th>By</th><th>Tasks</th><th></th></tr></thead><tbody>' + (rows || '<tr><td colspan="4" class="empty">Nothing split yet.</td></tr>') + '</tbody></table></div>';
  }
  function skills() {
    var people = (DB.users || []).filter(function (u) { return u.role !== 'Client' && u.status !== 'Disabled' && u.role !== 'Super Admin'; });
    var of = function (id) { var s = D.skills.filter(function (x) { return x.user_id === id; })[0]; return s ? s.skills : ''; };
    return '<div class="card tw"><h3>Who does what</h3><p class="faint sm">Only people with something written here are given tasks.</p><table><tbody>' + people.map(function (u) {
      return '<tr><td><b>' + esc(u.name) + '</b><div class="faint sm">' + esc(u.role) + '</div></td><td><input class="inp ts-wide lb-sk" data-id="' + u.id + '" maxlength="200" placeholder="e.g. AWS cloud" value="' + esc(of(u.id)) + '"></td></tr>';
    }).join('') + '</tbody></table><div class="row" style="margin-top:10px"><button class="btn sm pri" data-a="lbSkills">Save skills</button></div></div>';
  }
  function body() {
    if (!D) return hd('Project Lab') + '<div class="card empty">Loading…</div>';
    return hd('Project Lab', 'Turn a project document into tasks for the team.') + form() + runs() + (isLead() ? skills() : '');
  }

  var base64 = function (file) {
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1] || ''); }; r.onerror = no; r.readAsDataURL(file); });
  };
  ACT.lbSplit = async function () {
    if (busy) return;
    var f = el('lb-f').files[0], name = el('lb-n').value.trim(), text = el('lb-t').value.trim();
    if (!name) { toast('Give the project a name'); return; }
    if (!f && !text) { toast('Upload the project document or describe the work'); return; }
    if (f && !/\.(pdf|txt|md)$/i.test(f.name)) { toast('Use a PDF or text file. Save Word files as PDF first'); return; }
    if (f && f.size > 6 * 1024 * 1024) { toast('That file is over 6 MB'); return; }
    var body = { name: name, text: text };
    busy = true; var btn = document.querySelector('[data-a="lbSplit"]'); btn.disabled = true; btn.textContent = 'Splitting…';
    try {
      if (f) {
        body.file_name = f.name;
        if (/\.pdf$/i.test(f.name)) body.pdf = await base64(f); else body.text = (text ? text + '\n\n' : '') + await f.text();
      }
      var r = await sb().functions.invoke('project-lab', { body: body });
      if (r.error) {
        var why = null; try { why = await r.error.context.json(); } catch (e) { }
        throw new Error((why && why.message) || 'That did not work. Try again');
      }
      draft = { name: '', text: '' };
      var tasks = (r.data && r.data.tasks) || [];
      modal('<h2>' + esc(name) + ': ' + tasks.length + ' task' + (tasks.length === 1 ? '' : 's') + ' assigned</h2><div class="tw"><table><thead><tr><th>Task</th><th>Who</th><th>Due</th></tr></thead><tbody>' + tasks.map(function (t) {
        return '<tr><td>' + esc(t.title) + '</td><td>' + esc(t.who || 'Unassigned') + '</td><td>' + esc(t.due || '') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="row" style="margin-top:12px"><button class="btn pri" data-a="lbDone">Done</button></div>', true);
    } catch (e) { toast(e.message || 'That did not work'); }
    busy = false; btn = document.querySelector('[data-a="lbSplit"]'); if (btn) { btn.disabled = false; btn.textContent = 'Split and assign'; }
  };
  // new tasks were written on the server: team leads reload the app so it holds them, members just re-read their work
  async function fresh() {
    if (document.body.classList.contains('techuser')) { await GXTech.reload(); show(); }
    else location.reload();
  }
  ACT.lbDone = function () { closeM(); fresh(); };
  ACT.lbUndo = function (id) {
    modal('<h2>Undo this split?</h2><p class="sm">Its tasks that nobody has started will be deleted. Started tasks stay.</p><div class="row"><button class="btn" style="background:var(--red);color:#fff;border-color:var(--red)" data-a="lbUndo2" data-v="' + id + '">Undo</button><button class="btn" data-a="closeM">Cancel</button></div>');
  };
  ACT.lbUndo2 = async function (id) {
    var r = await sb().rpc('lab_undo', { p_id: Number(id) });
    closeM();
    if (r.error) { toast(r.error.message); return; }
    toast(r.data + ' task' + (r.data === 1 ? '' : 's') + ' removed'); setTimeout(fresh, 900);
  };
  ACT.lbSkills = async function () {
    var inputs = [].slice.call(document.querySelectorAll('.lb-sk'));
    for (var i = 0; i < inputs.length; i++) {
      var id = inputs[i].dataset.id, v = inputs[i].value.trim();
      var had = D.skills.filter(function (x) { return x.user_id === id; })[0];
      var q = v ? (!had || had.skills !== v ? sb().from('tech_skills').upsert({ user_id: id, skills: v }) : null) : (had ? sb().from('tech_skills').delete().eq('user_id', id) : null);
      if (!q) continue;
      var r = await q; if (r.error) { toast(r.error.message); return; }
    }
    toast('Saved'); show();
  };
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'lb-n') draft.name = e.target.value; if (e.target && e.target.id === 'lb-t') draft.text = e.target.value; });

  window.GXLab = { body: body, show: show };
})();
