/* User guide page + guided tour. Plain JS, no storage in the database: "tour seen" is remembered per person in this browser.
   Loaded after app.js (uses its globals: S, can, go, render, closeM, esc, hd, NAVS, ROLES, PG, ACT, ACTIONS, pTabs, PORTAL). */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var KEY = function () { return 'gxos.tour.v1.' + (window.GX_ME ? GX_ME.id : 'demo'); };
  var seen = function () { try { return localStorage.getItem(KEY()) === '1'; } catch (e) { return true; } };
  var markSeen = function () { try { localStorage.setItem(KEY(), '1'); } catch (e) { /* private mode: it just shows again */ } };
  var label = function (k) { var f = NAVS.flatMap(function (s) { return s[1]; }).find(function (x) { return x[0] === k; }); return f ? f[1] : k; };
  var isClientUser = function () { return !!(window.GX_ME && GX_ME.isClient); };

  /* ------------------------------------------------------------------ guide content */
  // [module key, what it is for, how to use it]
  var MODULES = [
    ['overview', 'Your daily starting point: progress, money and what needs attention across clients.', [
      'Use <b>Scan for risks with Claude</b> to get the biggest risks to projects and cash this week.',
      'Jump to any module from the sidebar, or press <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> to search and go.']],
    ['tasks', 'Every task across all clients, owned either by GoXL or by the client.', [
      'Switch between <b>Kanban</b> and <b>Table</b>. Filter by owner, client or text.',
      'Open a task to change its status, due date, priority or owner, and to read client comments and uploads.',
      'Tick several rows to release, hold or stop them together.',
      'Client-owned tasks appear in the client\'s portal under <b>My tasks</b>.',
      'Use the <b>Team tasks</b> switch at the top for work that is not tied to a client. Add a task, assign it to a teammate, move it from To do to In progress, and mark it done. <b>My tasks</b> shows only yours.']],
    ['calendar', 'Meetings and task due dates in one month view.', [
      'Turn the layers on or off to see only meetings or only tasks.',
      'Meetings with status <b>Scheduled</b> also go to Google Calendar once it is connected (see Integrations).']],
    ['support', 'Messages sent from the client portal. Reply here and the client sees it in their portal.', [
      'Pick a client on the right to open their conversation.',
      'Unread client messages show as a number on the sidebar item.']],
    ['crm', 'Leads, from first contact to signed contract. A company stays a lead until the contract is signed and the advance is received.', [
      'Add a lead with <b>+ Quick create</b> or from this page, then move it along as the conversation progresses.',
      'Open a lead to see its steps: meeting, proposal, contract signed, advance received, project code.']],
    ['proposals', 'After the meeting, upload the proposal. The details are read from it and the company stays a lead.', [
      'Click <b>Upload proposal</b> and choose the file (PDF, Word or photo). GoXL OS fills in the company, value, date and advance. Check them and save.',
      'Once the contract is signed and the advance is in, create the project code, then click <b>Build project plan</b> to create the stages, deliverables and tasks.']],
    ['contracts', 'Agreements with clients. Sign the contract and record the advance, then create the project code.', [
      'Click <b>Upload agreement</b> and choose the file. The contract number, dates, value and advance % fill in. Check them and save.',
      'Mark it <b>Signed</b>, enter the advance received (amount, date, reference) and save, then click <b>Create project code</b>.',
      'After that, create the client\'s login in <b>Users &amp; access</b>.']],
    ['clients', 'One workspace per client with everything about them in one place.', [
      'Open a client to see their project, tasks, meetings, documents and money.',
      'Use the <b>Portal access</b> tab to create the client\'s login and manage who in their team can sign in.']],
    ['projects', 'Each client engagement as a project: stages, deliverables and a timeline.', [
      'Check the next milestone, the overall progress bar and the Gantt view for each client.',
      'Click <b>Open workspace</b> to jump into that client.']],
    ['meetings', 'Meeting sessions, notes, transcripts and approved minutes.', [
      'Click <b>Start a meeting session</b> to take notes live, or open a past meeting to add its transcript.',
      'A meeting waiting for its transcript shows <b>Awaiting transcript</b>. Paste the transcript into the meeting.',
      'With the Claude connector, you can tell Claude to add a Wispr Flow transcript to a client\'s meeting directly.']],
    ['preport', 'One progress report per client: milestones, payments, decisions and what is needed next.', [
      'Choose a client at the top right. Switch between the internal and client versions.',
      'Use <b>Draft client report with Claude</b> for a client-ready write-up.']],
    ['accdash', 'The money picture: invoiced, received, outstanding and overdue, plus expenses.', [
      'Overdue and outstanding amounts are worked out live from the invoices.']],
    ['invoices', 'Invoices raised from contract payment milestones, with 18% GST.', [
      'A milestone invoice becomes a draft when its deliverables are complete.',
      'Open an invoice and click <b>Record payment</b> to log what the client paid, with the method and bank reference.']],
    ['payments', 'Every payment received and every approved expense paid out.', [
      'Read-only ledger. Payments are recorded on the invoice, expenses on the Expenses page.']],
    ['expenses', 'Company expenses with an approval step.', [
      'Add an expense, attach the bill, and approve or reject it. Only approved expenses count in the ledger.']],
    ['bills', 'Bills and receipts, filed once checked.', [
      'New items wait in <b>New</b>. File them once you have checked them.']],
    ['team', 'Your team and their workload, taken from assigned tasks.', [
      'Open tasks, completed work and overdue items are counted per person.']],
    ['users', 'Super Admin: create logins and choose exactly what each person can open.', [
      'Click <b>+ New user</b>, enter name and work email, and pick a role. The access grid fills in that role\'s defaults and you can change any line.',
      'Choose <b>Client (portal login)</b> to give a client access to their own portal only, and pick which client.',
      'Leave <b>Send an invitation link</b> selected so the person sets their own password. A temporary password must be changed at first sign-in.',
      'Use <b>Reset password</b> on a user if they are locked out.']],
    ['reports', 'Live reports from the records.', [
      'Copy the summary text, or ask Claude for a client-ready version.']],
    ['documents', 'Proposals, contracts, reports, SOPs, deliverables and client uploads for each client.', [
      'Pick a client at the top right.']],
    ['communication', 'Every email and WhatsApp message with its delivery status, plus the WhatsApp inbox.', [
      'Messages can wait for approval before they go out. Check the status column for what has been sent.',
      'The <b>WhatsApp</b> tab shows what clients write to your WhatsApp Business number, one conversation per person. Numbers are matched to clients from <b>Contacts</b>, so save each client\'s number with the country code.',
      'You can reply freely for 24 hours after a client\'s last message. After that, WhatsApp only allows an approved template.',
      'A red number on Communication in the sidebar means unread WhatsApp messages.']],
    ['integrations', 'Connect GoXL OS to other tools. Only what is really connected shows as connected.', [
      '<b>Google Calendar</b>: connect the shared GoXL calendar, or your own calendar, so Scheduled meetings appear there.',
      '<b>Claude connector</b>: lets team members work with GoXL OS from Claude. <b>Test connection</b> checks GoXL Intelligence.']],
    ['settings', 'Your account and notification preferences.', [
      'Set reminder frequency and quiet hours. Your name, email and role are shown here, along with sign-out and password options.']]
  ];

  var RECIPES = [
    // [title, needs (modules, all must be openable), steps]
    ['Create a login for a team member', ['users'], [
      'Go to <b>Users &amp; access</b> and click <b>+ New user</b>.',
      'Enter their name and work email, then choose a role.',
      'Keep <b>Send an invitation link</b> selected and click <b>Create user</b>. They get an email and set their own password.']],
    ['Onboard a client who signed before GoXL OS', ['contracts', 'users'], [
      'Go to <b>Contracts</b> and click <b>+ Add contract</b>. Type the company name, contract number, dates and value, set the status to <b>Signed</b> and enter the advance received.',
      'Open the contract and click <b>Create project code</b>. That creates the client.',
      'Go to <b>Users &amp; access</b> and click <b>+ New user</b>. Pick the role <b>Client (portal login)</b> and choose that client.',
      'Send the invitation link. The client signs in to their own portal.']],
    ['Start a project from an agreed proposal', ['proposals'], [
      'First sign the contract, record the advance and create the project code (from the contract or the lead).',
      'Go to <b>Proposals</b> and click <b>Build project plan</b>.',
      'Review the plan GoXL OS builds from it, set the start date and confirm.',
      'Open the client to see the project, and create their portal login when ready.']],
    ['Add a meeting transcript', ['meetings'], [
      'Open the meeting in <b>Meetings</b> and paste the transcript, or tell Claude (with the GoXL OS connector) to add a Wispr Flow transcript to that client.',
      'Review the minutes, then approve them so the client can see the decisions.']],
    ['Connect Google Calendar', ['integrations'], [
      'Go to <b>Integrations</b> and find the Google Calendar card.',
      'Click <b>Connect</b> and sign in with the Google account to use. If Google shows an unverified app notice, choose Advanced, then Continue.',
      'Create a meeting with status <b>Scheduled</b> and it appears on the calendar.']],
    ['Assign a task to a teammate', ['tasks'], [
      'Open <b>Tasks</b> and click <b>Team tasks</b> at the top.',
      'Click <b>+ New team task</b>, write what needs doing, pick who does it and the due date.',
      'The assignee finds it under <b>My tasks</b>. They click <b>Start</b>, then <b>Mark done</b> when it is finished.']],
    ['Reply to a client on WhatsApp', ['communication'], [
      'Save the client\'s number with country code under <b>Communication → Contacts</b>.',
      'Open <b>Communication → WhatsApp</b> and pick the conversation. Unread ones have a red number.',
      'Type your reply and click <b>Send on WhatsApp</b>. If the last message from them is over 24 hours old, send an approved template instead.']],
    ['Ask GoXL Intelligence', [], [
      'Click <b>Ask GoXL Intelligence</b> at the top right.',
      'Ask about clients, tasks or money, for example "What is overdue this week?". Answers come from the records you can see.']]
  ];

  var CLIENT_SECTIONS = [
    ['Home', 'A summary of your project: progress, what is waiting for you, your next milestone and what you have paid so far.'],
    ['My tasks', 'The things GoXL needs from you. Each task tells you what to do: upload a file, type an answer, or approve something. Finish it from the task, and add a comment if you want to tell GoXL anything.'],
    ['This week', 'The weekly plan GoXL shares with you: what is planned, what was done, what was reviewed and what changes. It appears once GoXL has shared it.'],
    ['Hurdles', 'Tell GoXL early if something is in the way, and say how serious it is. GoXL adjusts the plan with you. You can also see the hurdles GoXL has shared and how they were resolved.'],
    ['Roadmap or Launch plan', 'Your project stage by stage, with dates and how far along each stage is.'],
    ['Meetings and Sessions', 'Upcoming and past meetings, with the decisions once GoXL has approved the minutes, and the sessions that are planned or completed with what was covered.'],
    ['Documents', 'Proposals, contracts, reports and the files you have uploaded. Use Upload to send GoXL a document.'],
    ['Invoices', 'What has been invoiced, including GST, and what is paid.'],
    ['Handover', 'Appears when your project has deliverables. Check each deliverable and accept the handover when you have received everything.'],
    ['Report', 'A plain-language progress report for your project.'],
    ['Support', 'Send GoXL a message. Replies appear here, and an unread reply shows a number on the tab.']
  ];

  /* ------------------------------------------------------------------ guide page */
  var btn = function (a, v, t, cls) { return '<button class="btn ' + (cls || '') + '" data-a="' + a + '"' + (v ? ' data-v="' + v + '"' : '') + '>' + t + '</button>'; };

  function recipeCard(r) {
    return '<div class="card gd-card" data-s="' + esc((r[0] + ' ' + r[2].join(' ')).replace(/<[^>]+>/g, ' ').toLowerCase()) + '"><h3>' + r[0] + '</h3><ol class="gd-l gd-n">' +
      r[2].map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol></div>';
  }

  function rolesTable() {
    var mods = NAVS.flatMap(function (s) { return s[1]; });
    return '<div class="card tw gd-card" data-s="roles access default who can open"><table class="gd-roles"><thead><tr><th>Role</th><th>Can open (default)</th></tr></thead><tbody>' +
      Object.keys(ROLES).map(function (n) {
        var acc = ROLES[n]();
        var ok = mods.filter(function (m) { return acc[m[0]] && acc[m[0]] !== 'none'; });
        var txt = ok.length === mods.length ? 'Everything' :
          ok.length === mods.length - 1 && !acc.users ? 'Everything except Users &amp; access' :
          ok.map(function (m) { return esc(m[1]) + (acc[m[0]] === 'view' ? ' (view)' : ''); }).join(', ');
        return '<tr><td><b>' + esc(n) + '</b></td><td>' + txt + '</td></tr>';
      }).join('') + '</tbody></table><p class="faint sm" style="margin:8px 0 0">These are the starting points. Super Admin can change any line when creating or editing a user. <b>Client</b> logins open only that client\'s own portal.</p></div>';
  }

  function staffGuide() {
    var me = window.GX_ME;
    var shown = MODULES.filter(function (m) { return can(m[0]); });
    var recipes = RECIPES.filter(function (r) { return r[1].every(can); });
    var out = hd('User guide', me ? 'How GoXL OS works for ' + esc(me.role) + '. You only see what your role can open.' : 'How GoXL OS works. You only see what your role can open.',
      btn('tour', '', 'Take the tour', 'pri'));
    out += '<div class="gd-top"><input class="inp" id="gdq" placeholder="Search this guide" autocomplete="off" aria-label="Search this guide"></div>';

    out += '<div class="gd-h">Getting around</div><div class="gd-grid">' +
      '<div class="card gd-card" data-s="getting around sidebar search command bar quick create keyboard shortcuts bell notifications"><h3>The basics</h3><ul class="gd-l">' +
      '<li>The <b>sidebar</b> groups everything by area. Click <b>⇤</b> at the top to collapse it.</li>' +
      '<li>Press <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> or use the <b>search bar</b> to find a client, task, lead or meeting, or to jump to any page.</li>' +
      '<li><b>+ Quick create</b> starts a task, lead, expense, meeting session or proposal from anywhere.</li>' +
      '<li>The <b>bell</b> lists overdue tasks and other things that need you.</li>' +
      '<li>Press <kbd>?</kbd> for keyboard shortcuts.</li></ul></div>' +
      '<div class="card gd-card" data-s="ask goxl intelligence claude ai assistant"><h3>GoXL Intelligence</h3><p class="gd-p">Click <b>Ask GoXL Intelligence</b> to ask Claude about clients, tasks and money. It reads the records you can open and says where each answer came from.</p></div>' +
      '<div class="card gd-card" data-s="saved sync status saving data storage"><h3>Your data is saved</h3><p class="gd-p">Changes save automatically. The status at the top shows <b>Saving…</b> and then <b>Saved</b>. If it says <b>Not saved, retrying</b>, keep the page open until it clears.</p></div>' +
      '</div>';

    if (recipes.length) out += '<div class="gd-h">Common jobs, step by step</div><div class="gd-recipes">' + recipes.map(recipeCard).join('') + '</div>';

    out += '<div class="gd-h">Your modules</div><div class="gd-grid">' + shown.map(function (m) {
      return '<div class="card gd-card" data-s="' + esc((label(m[0]) + ' ' + m[1] + ' ' + m[2].join(' ')).replace(/<[^>]+>/g, ' ').toLowerCase()) + '"><h3>' + esc(label(m[0])) + '<span class="sp"></span>' + btn('nav', m[0], 'Open', 'sm') + '</h3><p class="gd-p">' + m[1] + '</p><ul class="gd-l">' +
        m[2].map(function (b) { return '<li>' + b + '</li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>';

    if (can('users')) out += '<div class="gd-h">Roles and access</div>' + rolesTable();
    out += '<div class="card empty gd-empty" id="gdnone">Nothing in the guide matches that search.</div>';
    out += '<p class="faint sm" style="margin-top:14px">Need something this guide does not cover? Ask GoXL Intelligence, or message the GoXL team.</p>';
    return out;
  }

  function clientGuide() {
    var out = '<div class="card" style="margin-bottom:14px"><h3>How to use your portal</h3><p class="gd-p">This is your private space with GoXL. Everything here is about your project only. ' + btn('tour', '', 'Take the tour', 'sm pri') + '</p>' +
      '<ol class="gd-l gd-n"><li>Start on <b>Home</b> to see what is waiting for you.</li><li>Open <b>My tasks</b> and finish what GoXL asked for. Each task says whether to upload, answer or approve.</li><li>Use <b>Support</b> any time you have a question. GoXL replies there.</li></ol></div>' +
      '<div class="grid g2">' + CLIENT_SECTIONS.map(function (s) { return '<div class="card"><h3>' + s[0] + '</h3><p class="gd-p" style="margin:0">' + s[1] + '</p></div>'; }).join('') + '</div>';
    if (window.GXCal && GXCal.enabled && GXCal.enabled()) out += '<div class="card" style="margin-top:14px"><h3>Meetings on your calendar</h3><p class="gd-p" style="margin:0">On <b>Home</b>, use <b>Add meetings to your Google Calendar</b> and your GoXL meetings will appear there automatically.</p></div>';
    out += '<p class="faint sm" style="margin-top:14px">Forgot your password? Use <b>Forgot password?</b> on the sign-in page and we will email you a reset link.</p>';
    return out;
  }

  PG.guide = function () { return staffGuide(); };

  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'gdq') return;
    var q = e.target.value.trim().toLowerCase(), any = false;
    document.querySelectorAll('#main .gd-card').forEach(function (c) { var hit = !q || (c.dataset.s || '').indexOf(q) >= 0; c.hidden = !hit; if (hit) any = true; });
    document.querySelectorAll('#main .gd-h').forEach(function (h) {
      var n = h.nextElementSibling, vis = false;
      while (n && !n.classList.contains('gd-h')) { if (n.querySelector && (n.classList.contains('gd-card') ? !n.hidden : n.querySelector('.gd-card:not([hidden])'))) vis = true; n = n.nextElementSibling; }
      h.hidden = !vis;
    });
    var none = $('#gdnone'); if (none) none.style.display = any ? 'none' : 'block';
  });

  /* ------------------------------------------------------------------ navigation hooks */
  var _T = pTabs;
  pTabs = function (c) { return _T(c).concat([['guide', 'Guide']]); };

  ACT.guide = function () { S.portal ? (S.ptab = 'guide', render()) : go('guide'); window.scrollTo(0, 0); };

  // Sidebar links (staff only; the portal has no sidebar and uses the Guide tab).
  function addHelpNav() {
    if ($('#helpnav') || !$('#side')) return;
    var d = document.createElement('div'); d.id = 'helpnav';
    d.innerHTML = '<button class="ni" data-a="guide" data-gd="guide" title="User guide"><svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 19V5M9 8h6M9 12h6"/></svg><span class="t">User guide</span></button>' +
      '<button class="ni" data-a="tour" title="Take the tour"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/></svg><span class="t">Take the tour</span></button>';
    $('#side').insertBefore(d, $('#sidefoot'));
  }

  var _R = render;
  render = function () {
    _R();
    addHelpNav();
    var g = document.querySelector('#helpnav [data-gd="guide"]'); if (g) g.classList.toggle('on', !S.portal && S.page === 'guide');
    if (S.page === 'guide' && !S.portal && !can('guide')) $('#main').innerHTML = staffGuide();
    maybeAutoStart();
  };

  var _P = PORTAL;
  PORTAL = function () {
    var out = _P();
    if (!(S.psign && S.ptab === 'guide')) return out;
    var k = '<p class="faint sm" style="margin-top:14px">You only see', blk = clientGuide();
    return out.indexOf(k) >= 0 ? out.replace(k, blk + k) : out + blk;
  };

  ACTIONS.push(['User guide', 'Help', function () { ACT.guide(); }], ['Take the tour', 'Help', function () { ACT.tour(); }]);

  /* ------------------------------------------------------------------ guided tour */
  var T = null; // {steps, i}

  var MODULE_TIPS = {
    overview: 'Your daily starting point: progress, money and what needs attention.',
    tasks: 'Every task across clients, on a board or table. Filter, open a task to update it, and release or hold groups of tasks.',
    clients: 'One workspace per client. Open a client for their project, meetings, documents and portal login.',
    crm: 'Leads from first contact to proposal.',
    calendar: 'Meetings and due dates in one view.',
    meetings: 'Run meeting sessions, keep transcripts and approve minutes.',
    invoices: 'Invoices raised from contract milestones, with GST. Record payments here.',
    users: 'Create logins and choose what each person can open.'
  };

  function firstName() { return window.GX_ME && GX_ME.name ? String(GX_ME.name).split(' ')[0] : ''; }

  function buildSteps() {
    var s = [];
    var hi = firstName();
    if (S.portal || isClientUser()) {
      s.push({ t: 'Welcome' + (hi ? ', ' + hi : '') + '!', b: 'This is your private GoXL portal. A short tour will show you where things are. It takes about a minute.' });
      s.push({ sel: '.pbanner', t: 'Your project at a glance', b: 'See how far along your project is and how many tasks are waiting for you.' });
      s.push({ sel: '.tabs', t: 'Everything is in these tabs', b: 'Home, tasks, the weekly plan, meetings, documents, invoices, your report and support are all one click away.' });
      s.push({ sel: '.tab[data-v="tasks"]', t: 'My tasks', b: 'These are the things GoXL needs from you. Upload a file, type an answer or approve, and the task is done.' });
      s.push({ sel: '.tab[data-v="support"]', t: 'Need help?', b: 'Send GoXL a message here. Replies appear in the same place.' });
      s.push({ sel: '.tab[data-v="guide"]', t: 'The guide', b: 'Open the Guide tab any time to read how each part of the portal works or to take this tour again.' });
      s.push({ t: 'You are all set', b: 'Start with Home or My tasks. You can replay this tour from the Guide tab.' });
      return s;
    }
    s.push({ t: 'Welcome' + (hi ? ', ' + hi : '') + '!', b: 'This quick tour shows you around GoXL OS' + (window.GX_ME ? ' as ' + esc(GX_ME.role) : '') + '. You only see the parts your role can open.' });
    s.push({ sel: '#nav', nav: true, t: 'Your sidebar', b: 'Everything is grouped by area. Click an item to open it. The number badges show overdue tasks and unread client messages.' });
    ['overview', 'tasks', 'clients', 'meetings', 'users', 'invoices', 'crm'].filter(can).slice(0, 5).forEach(function (k) {
      s.push({ sel: '#nav .ni[data-v="' + k + '"]', nav: true, t: label(k), b: MODULE_TIPS[k] });
    });
    s.push({ sel: '#gs', t: 'Search and jump', b: 'Find a client, task, lead or meeting, or jump to any page. Press Ctrl or ⌘ + K to start typing from anywhere.' });
    s.push({ sel: '#bQc', t: 'Quick create', b: 'Start a task, lead, expense, meeting session or proposal from any page.' });
    s.push({ sel: '#bAi', t: 'GoXL Intelligence', b: 'Ask Claude about your clients, tasks and money. It reads the records you can open.' });
    s.push({ sel: '#bBell', t: 'Notifications', b: 'The bell shows overdue tasks and other things that need you.' });
    s.push({ sel: '#bPortal', t: 'See what clients see', b: 'Preview the client portal to check exactly what a client sees.' });
    s.push({ sel: '#helpnav', nav: true, t: 'Help is always here', b: 'Open the User guide for step-by-step help, or replay this tour whenever you like.' });
    s.push({ t: 'You are all set', b: 'Open the User guide any time you want a refresher.' });
    return s;
  }

  function visible(el) { if (!el) return false; var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }

  function ensureOverlay() {
    var o = $('#tour');
    if (o) return o;
    o = document.createElement('div'); o.id = 'tour';
    o.innerHTML = '<div id="tsp"></div><div id="tpop" role="dialog" aria-modal="true" aria-label="Guided tour"><div class="tk" id="tk"></div><h3 id="tt"></h3><p id="tb"></p>' +
      '<div class="tr"><button class="btn ghost sm" data-t="skip">Skip tour</button><span class="sp"></span><button class="btn sm" data-t="back">Back</button><button class="btn pri sm" data-t="next">Next</button></div><div class="tdots" id="tdots"></div></div>';
    document.body.appendChild(o);
    o.addEventListener('click', function (e) {
      var b = e.target.closest('[data-t]'); if (!b) return;
      var a = b.dataset.t; if (a === 'next') go_(1); else if (a === 'back') go_(-1); else end(true);
    });
    return o;
  }

  var small = function () { return matchMedia('(max-width:760px)').matches; };
  function usable(i) { var st = T.steps[i]; if (!st.sel) return true; if (st.nav && small()) document.body.classList.add('nav'); return visible($(st.sel)); }

  function go_(d) {
    var n = T.i + d;
    while (n >= 0 && n < T.steps.length && !usable(n)) n += d;
    if (n >= T.steps.length) { end(true); return; }
    if (n < 0) return;
    T.i = n; draw();
  }

  function draw() {
    var st = T.steps[T.i], o = ensureOverlay(), sp = $('#tsp'), pop = $('#tpop');
    document.body.classList.toggle('nav', !!st.nav && small());
    var el = st.sel ? $(st.sel) : null;
    o.classList.toggle('center', !el);
    var visibleSteps = T.steps.filter(function (x, i) { return i === T.i || !x.sel || (x.nav && true) || visible($(x.sel)); });
    var pos = visibleSteps.indexOf(st) + 1;
    $('#tk').textContent = 'Step ' + pos + ' of ' + visibleSteps.length;
    $('#tt').textContent = st.t; $('#tb').innerHTML = st.b;
    $('#tdots').innerHTML = visibleSteps.map(function (x) { return '<i class="' + (x === st ? 'on' : '') + '"></i>'; }).join('');
    var last = T.i === T.steps.length - 1;
    var next = pop.querySelector('[data-t="next"]'); next.textContent = last ? 'Done' : (T.i === 0 ? 'Start' : 'Next');
    pop.querySelector('[data-t="back"]').style.visibility = T.i === 0 ? 'hidden' : 'visible';
    pop.querySelector('[data-t="skip"]').style.visibility = last ? 'hidden' : 'visible';
    var vw = innerWidth, vh = innerHeight, w = pop.offsetWidth, h = pop.offsetHeight, x, y;
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      var r = el.getBoundingClientRect(), pad = 5;
      sp.style.left = (r.left - pad) + 'px'; sp.style.top = (r.top - pad) + 'px'; sp.style.width = (r.width + pad * 2) + 'px'; sp.style.height = (r.height + pad * 2) + 'px';
      if (r.right + 16 + w < vw) { x = r.right + 16; y = r.top; }
      else if (r.bottom + 16 + h < vh) { x = r.left; y = r.bottom + 16; }
      else if (r.top - 16 - h > 0) { x = r.left; y = r.top - 16 - h; }
      else { x = (vw - w) / 2; y = (vh - h) / 2; }
    } else { x = (vw - w) / 2; y = Math.max(24, (vh - h) / 2.4); }
    pop.style.left = Math.max(12, Math.min(x, vw - w - 12)) + 'px';
    pop.style.top = Math.max(12, Math.min(y, vh - h - 12)) + 'px';
    next.focus({ preventScroll: true });
  }

  function end(mark) {
    if (mark) markSeen();
    T = null; document.body.classList.remove('nav');
    var o = $('#tour'); if (o) o.remove();
  }

  function start() {
    if (T) end(false);
    var steps = buildSteps();
    // keep the welcome and goodbye cards plus any step whose target can be shown
    T = { steps: steps, i: 0 };
    ensureOverlay(); draw();
  }

  ACT.tour = function () {
    closeM();
    var o = $('#np'); if (o) o.classList.remove('on');
    if (!S.portal && !isClientUser() && S.page === 'guide') { /* stay on the guide; the tour only points at the frame */ }
    start();
  };

  document.addEventListener('keydown', function (e) {
    if (!T) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(true); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { if (e.target && e.target.dataset && e.target.dataset.t) return; e.preventDefault(); go_(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go_(-1); }
  }, true);
  addEventListener('resize', function () { if (T) draw(); });

  /* ------------------------------------------------------------------ first sign-in */
  var autoDone = false;
  function maybeAutoStart() {
    if (autoDone || window.GX_DEMO || !window.GX_ME || T) return;
    autoDone = true;
    if (seen() || S.as) return;
    setTimeout(function () { if (!T && !seen() && !$('#ov.on') && !$('#auth.on')) start(); }, 800);
  }

  window.GXGuide = { start: start, seen: seen, key: KEY };
})();
