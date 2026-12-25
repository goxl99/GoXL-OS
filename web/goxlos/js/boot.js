/* Start-up: pick demo or Supabase mode, sign in, load data, draw the app. */
(async function () {
  'use strict';
  var cfg = window.GX_CONFIG || {};
  window.GX_DEMO = !cfg.supabaseUrl || !cfg.supabaseAnonKey;
  var $ = function (s) { return document.querySelector(s); };
  GXApp.logo();

  var pill = $('#syncs'), out = $('#bOut');
  GXStore.onStatus = function (s) {
    if (window.GX_DEMO) return;
    pill.classList.add('on');
    pill.classList.toggle('err', s === 'error' || s === 'denied');
    pill.classList.toggle('ok', s === 'saved');
    pill.textContent = { pending: 'Unsaved changes', saving: 'Saving…', saved: 'Saved', error: 'Not saved, retrying', denied: 'Not allowed' }[s] || '';
  };
  GXStore.normalize = GXApp.normalize;
  GXStore.onRemote = function (D) { GXApp.setDB(D); GXStore.rebase(D); applyMe(D); GXApp.render(); };

  function applyMe(D) {
    var me = window.GX_ME, S = GXApp.S;
    document.body.classList.toggle('clientuser', !!(me && me.isClient));
    var first = D.clients[0] && D.clients[0].id || null;
    ['cid', 'sc', 'rc', 'dc'].forEach(function (k) { if (!D.clients.some(function (c) { return c.id === S[k]; })) S[k] = first; });
    if (me && me.isClient) { S.portal = true; S.psign = true; S.cid = me.clientId; if (!S.ptab || S.ptab === 'tasks') S.ptab = 'home'; }
  }

  function fatal(msg) {
    $('#main').innerHTML = '<div class="card empty"><b style="color:var(--g1)">Could not load GoXL OS</b><p>' + String(msg).replace(/[<>&]/g, '') + '</p><button class="btn pri" onclick="location.reload()">Try again</button></div>';
  }

  try {
    if (window.GX_DEMO) {
      GXStore.initLocal();
      var D0 = GXStore.loadLocal();
      GXApp.setDB(D0 || GXApp.seed());
      applyMe(GXApp.getDB());
      out.style.display = 'none';
      GXApp.render();
      return;
    }

    GXStore.init(cfg);
    var p = await GXAuth.start();
    window.GX_ME = { id: p.id, name: p.name, email: p.email, role: p.role, isClient: p.role === 'Client', clientId: p.client_id || null };
    GXStore.setMe(window.GX_ME);
    if (p.role === 'Tech Member') {
      $('#av').title = p.name + ' · ' + p.email;
      out.style.display = '';
      out.onclick = function () { GXAuth.signOut(); };
      GXApp.setDB(GXStore._buildDB({ clients: [], items: [], org: [], settings: [], profiles: [] }));
      await GXTech.startMember();
      return;
    }
    var D = await GXStore.load();
    GXApp.setDB(D);
    GXStore.rebase(D);
    applyMe(D);
    $('#av').title = p.name + ' · ' + p.email;
    out.style.display = '';
    out.onclick = function () { GXAuth.signOut(); };
    GXApp.render();
    GXStore.startPolling();
  } catch (e) {
    console.error(e);
    fatal(e && e.message || e);
  }
})();
