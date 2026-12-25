/* GoXL OS data layer.
 *
 * The app (app.js) works on one in-memory object, DB, exactly as the preview did.
 * This file loads that object from Supabase, and after every save() works out which rows changed
 * and writes only those. Two modes:
 *   - Supabase: real login, row-level security, files in private storage.
 *   - Demo (no config.js values): everything stays in this browser's localStorage, like the preview.
 */
(function () {
  'use strict';

  // client arrays -> client_items.kind, company arrays -> org_items.kind
  var CK = { tasks: 'task', meetings: 'meeting', invoices: 'invoice', docs: 'doc', activity: 'activity', support: 'support', sessions: 'session' };
  var OK = { leads: 'lead', proposals: 'proposal', contracts: 'contract', team: 'team', expenses: 'expense', comms: 'comm', bills: 'bill', ttasks: 'ttask', cabatches: 'cabatch', tprojects: 'tproject', banklines: 'bankline' };
  var NEWEST = { ttask: 1, tproject: 1, bankline: 1, lead: 1, expense: 1, comm: 1, doc: 1, activity: 1, bill: 1 };      // arrays the app builds with unshift()
  var KEYLESS = { doc: 1, activity: 1, support: 1, comm: 1 };                          // no natural id: we add _k
  var KEYFIELD = { team: 'n', session: 'n' };                                          // everything else uses .id
  var REKEY = { task: 1, meeting: 1, invoice: 1, lead: 1, proposal: 1, expense: 1, bill: 1 };
  var CLIENT_ONLY_COLS = ['tasks', 'meetings', 'invoices', 'docs', 'activity', 'support', 'sessions', 'portal'];
  var SPECIAL = { clients: 1, users: 1, ai: 1 };
  var ORDER = ['clients', 'client_items', 'org_items', 'settings'];
  var CONFLICT = { clients: 'id', client_items: 'client_id,kind,key', org_items: 'kind,key', settings: 'key' };
  var LOCAL_KEY = 'goxl-os-demo-v1';

  var sb = null, cfg = null, ME = null, mode = 'local';
  var FP = null, SNAP = new Map(), LAST_DB = null, timer = null, flushing = Promise.resolve(), dirty = false;
  var onStatus = function () {}, onRemote = function () {}, normalize = function (D) { return D; };

  function uid() {
    return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(16).slice(2);
  }

  // key-order independent JSON, so Postgres re-ordering keys never looks like a change
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined && k !== '_off'; })
        .map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    }
    return JSON.stringify(v);
  }

  function keyOf(kind, it) {
    if (KEYLESS[kind]) { if (!it._k) it._k = uid(); return it._k; }
    var v = it[KEYFIELD[kind] || 'id'];
    if (v === undefined || v === null || v === '') { it._k = it._k || uid(); return it._k; }
    return String(v);
  }

  /* ---------- DB object <-> rows ---------- */

  function flatten(DB) {
    var m = new Map();
    function put(table, cid, kind, key, data, extra) {
      var k = table + '|' + (cid || '') + '|' + (kind || '') + '|' + key;
      m.set(k, { k: k, table: table, client_id: cid || null, kind: kind || null, key: key, data: data, json: stable(data), extra: extra || {} });
    }
    (DB.clients || []).forEach(function (c) {
      var rest = {};
      Object.keys(c).forEach(function (p) { if (CLIENT_ONLY_COLS.indexOf(p) < 0) rest[p] = c[p]; });
      put('clients', null, null, c.id, rest, { code: c.code || null, name: c.name || '', status: c.status || null });
      Object.keys(CK).forEach(function (prop) {
        var kind = CK[prop], arr = c[prop] || [];
        var order = NEWEST[kind] ? arr.map(function (_, i) { return arr.length - 1 - i; }) : arr.map(function (_, i) { return i; });
        order.forEach(function (i) { put('client_items', c.id, kind, keyOf(kind, arr[i]), arr[i]); });
      });
    });
    Object.keys(OK).forEach(function (prop) {
      var kind = OK[prop], arr = DB[prop] || [];
      var order = NEWEST[kind] ? arr.map(function (_, i) { return arr.length - 1 - i; }) : arr.map(function (_, i) { return i; });
      order.forEach(function (i) { put('org_items', null, kind, keyOf(kind, arr[i]), arr[i]); });
    });
    if (DB.ai) put('settings', null, null, 'ai', { tier: DB.ai.tier, features: DB.ai.features });
    Object.keys(DB).forEach(function (p) {
      if (CK[p] || OK[p] || SPECIAL[p] || DB[p] === undefined || DB[p] === null) return;
      put('settings', null, null, 'db.' + p, { v: DB[p] });
    });
    return m;
  }

  function buildDB(r) {
    var D = {
      clients: [], leads: [], proposals: [], contracts: [], team: [], expenses: [], comms: [], bills: [], ttasks: [], cabatches: [], tprojects: [], banklines: [],
      notif: { freq: 'Day before and on the due day', quiet: '21:00 to 08:00' },
      users: [],
      ai: { tier: 'default', features: { minutes: true, plan: true, reports: true, assistant: true, support: true }, log: [] }
    };
    var byId = {};
    r.clients.forEach(function (row) {
      var c = Object.assign({}, row.data, { id: row.id, code: row.code, name: row.name, status: row.status });
      Object.keys(CK).forEach(function (p) { c[p] = []; });
      c.portal = [];
      D.clients.push(c); byId[row.id] = c;
    });
    var propOf = {};
    Object.keys(CK).forEach(function (p) { propOf[CK[p]] = p; });
    r.items.forEach(function (row) {
      var c = byId[row.client_id]; if (c && propOf[row.kind]) c[propOf[row.kind]].push(row.data);
    });
    var orgProp = {};
    Object.keys(OK).forEach(function (p) { orgProp[OK[p]] = p; });
    r.org.forEach(function (row) { if (orgProp[row.kind]) D[orgProp[row.kind]].push(row.data); });
    D.clients.forEach(function (c) {
      Object.keys(CK).forEach(function (p) { if (NEWEST[CK[p]]) c[p].reverse(); });
    });
    Object.keys(OK).forEach(function (p) { if (NEWEST[OK[p]]) D[p].reverse(); });
    r.settings.forEach(function (row) {
      if (row.key === 'ai') { if (row.data.tier) D.ai.tier = row.data.tier; if (row.data.features) D.ai.features = Object.assign(D.ai.features, row.data.features); }
      else if (row.key.indexOf('db.') === 0) D[row.key.slice(3)] = row.data.v;
    });
    (r.profiles || []).forEach(function (p) {
      if (p.client_id) {
        var c = byId[p.client_id];
        if (c) c.portal.push({ id: p.id, name: p.name, email: p.email, role: p.client_role || 'Founder', status: p.status });
      } else {
        D.users.push(profileToUser(p));
      }
    });
    return D;
  }

  function profileToUser(p) {
    return { id: p.id, name: p.name, email: p.email, role: p.role, status: p.status, access: p.access || {}, mustChange: !!p.must_change_password };
  }

  /* ---------- Supabase reads ---------- */

  // Reads a whole table, 1000 rows per request (the server's cap). The first page also returns the total, so the
  // remaining pages are fetched in parallel (6 at a time) instead of one after another. Orders must be unique
  // (a tie-breaker is added by the callers) or rows could repeat or go missing between pages.
  async function fetchAll(table, build) {
    var size = 1000;
    var first = await build(sb.from(table).select('*', { count: 'exact' })).range(0, size - 1);
    if (first.error) throw first.error;
    var out = first.data || [];
    if (out.length < size) return out;
    var total = typeof first.count === 'number' ? first.count : null;
    if (total === null) {                       // no total available: walk the pages one by one
      for (var from = size; ; from += size) {
        var r = await build(sb.from(table).select('*')).range(from, from + size - 1);
        if (r.error) throw r.error;
        out = out.concat(r.data);
        if (r.data.length < size) break;
      }
      return out;
    }
    var starts = [];
    for (var f = size; f < total; f += size) starts.push(f);
    for (var i = 0; i < starts.length; i += 6) {
      var batch = await Promise.all(starts.slice(i, i + 6).map(function (a) {
        return build(sb.from(table).select('*')).range(a, a + size - 1);
      }));
      for (var j = 0; j < batch.length; j++) {
        if (batch[j].error) throw batch[j].error;
        out = out.concat(batch[j].data);
      }
    }
    return out;
  }

  // A tiny "has anything changed?" check: row count and newest change time of each table. Costs five small requests
  // instead of re-downloading everything, so polling stays cheap with hundreds of people signed in.
  async function fingerprint() {
    var tables = ['clients', 'client_items', 'org_items', 'settings', 'profiles'];
    var rs = await Promise.all(tables.map(function (t) {
      return sb.from(t).select('updated_at', { count: 'exact' }).order('updated_at', { ascending: false }).limit(1);
    }));
    var parts = [];
    for (var i = 0; i < rs.length; i++) {
      if (rs[i].error) return null;
      var row = (rs[i].data || [])[0];
      parts.push(tables[i] + ':' + rs[i].count + ':' + (row ? row.updated_at : ''));
    }
    return parts.join('|');
  }

  async function loadAll() {
    var rs = await Promise.all([
      fetchAll('clients', function (q) { return q.order('created_at').order('id'); }),
      fetchAll('client_items', function (q) { return q.order('seq'); }),
      fetchAll('org_items', function (q) { return q.order('seq'); }),
      fetchAll('settings', function (q) { return q.order('key'); }),
      fetchAll('profiles', function (q) { return q.order('created_at').order('id'); })
    ]);
    var D = buildDB({ clients: rs[0], items: rs[1], org: rs[2], settings: rs[3], profiles: rs[4] });
    return D;
  }

  /* ---------- Supabase writes ---------- */

  // _off is a display flag the app recomputes on every render; it is never stored
  function clean(d) { return JSON.parse(JSON.stringify(d, function (k, v) { return k === '_off' ? undefined : v; })); }

  function rowPayload(r) {
    var d = clean(r.data);
    if (r.table === 'clients') return { id: r.key, code: r.extra.code, name: r.extra.name, status: r.extra.status, data: d };
    if (r.table === 'client_items') return { client_id: r.client_id, kind: r.kind, key: r.key, data: d };
    if (r.table === 'org_items') return { kind: r.kind, key: r.key, data: d };
    return { key: r.key, data: d };
  }

  function groupBy(rows, f) {
    var g = {}, order = [];
    rows.forEach(function (r) { var k = f(r); if (!g[k]) { g[k] = []; order.push(k); } g[k].push(r); });
    return order.map(function (k) { return g[k]; });
  }

  function isDenied(e) {
    return e && (e.code === '42501' || e.status === 403 || /row-level security|permission denied|Not your workspace|Clients cannot|belongs to GoXL/i.test(e.message || ''));
  }

  async function rekeyInsert(row) {
    // Someone else used this id first. Take the next free number for the same prefix.
    var m = /^(.*?)(\d+)$/.exec(row.key);
    if (!m) throw new Error('Duplicate id ' + row.key);
    var q = sb.from(row.table).select('key').like('key', m[1] + '%');
    if (row.client_id) q = q.eq('client_id', row.client_id);
    if (row.kind) q = q.eq('kind', row.kind);
    var res = await q;
    if (res.error) throw res.error;
    var max = 0;
    res.data.forEach(function (x) { var n = /(\d+)$/.exec(x.key); if (n) max = Math.max(max, +n[1]); });
    var nk = m[1] + String(max + 1).padStart(m[2].length, '0');
    row.data[KEYFIELD[row.kind] || 'id'] = nk;
    row.key = nk;
    var ins = await sb.from(row.table).insert(rowPayload(row));
    if (ins.error) throw ins.error;
    return nk;
  }

  async function pushStaff(plan) {
    var renumbered = false;
    for (var t = 0; t < ORDER.length; t++) {
      var table = ORDER[t];
      var news = plan.news.filter(function (r) { return r.table === table; });
      var ups = plan.ups.filter(function (r) { return r.table === table; });
      var groups = groupBy(news, function (r) { return r.kind || ''; });
      for (var gi = 0; gi < groups.length; gi++) {
        var g = groups[gi];
        var res = await sb.from(table).insert(g.map(rowPayload));
        if (res.error) {
          if (res.error.code === '23505' && REKEY[g[0].kind]) {
            for (var i = 0; i < g.length; i++) {
              var one = await sb.from(table).insert(rowPayload(g[i]));
              if (one.error) {
                if (one.error.code === '23505' && REKEY[g[i].kind]) { await rekeyInsert(g[i]); renumbered = true; }
                else throw one.error;
              }
            }
          } else throw res.error;
        }
      }
      if (ups.length) {
        var u = await sb.from(table).upsert(ups.map(rowPayload), { onConflict: CONFLICT[table] });
        if (u.error) throw u.error;
      }
    }
    for (var d = ORDER.length - 1; d >= 0; d--) {
      var dt = ORDER[d];
      var dels = plan.dels.filter(function (r) { return r.table === dt; });
      var dg = groupBy(dels, function (r) { return (r.client_id || '') + '|' + (r.kind || ''); });
      for (var k = 0; k < dg.length; k++) {
        var rows = dg[k], keys = rows.map(function (r) { return r.key; });
        var q = sb.from(dt).delete();
        if (dt === 'clients') q = q.in('id', keys);
        else if (dt === 'settings') q = q.in('key', keys);
        else {
          if (dt === 'client_items') q = q.eq('client_id', rows[0].client_id);
          q = q.eq('kind', rows[0].kind).in('key', keys);
        }
        var dr = await q;
        if (dr.error) throw dr.error;
      }
    }
    return renumbered;
  }

  // Client-portal logins may only answer their own tasks, post messages and files, and accept deliverables.
  async function pushPortal(plan) {
    var handover = null;
    for (var i = 0; i < plan.news.length; i++) {
      var r = plan.news[i];
      if (r.table === 'client_items' && (r.kind === 'doc' || r.kind === 'support')) {
        var ins = await sb.from('client_items').insert(rowPayload(r));
        if (ins.error) throw ins.error;
      }
    }
    for (var j = 0; j < plan.ups.length; j++) {
      var u = plan.ups[j];
      if (u.table === 'client_items' && (u.kind === 'task' || u.kind === 'support' || u.kind === 'doc')) {
        var up = await sb.from('client_items').update({ data: clean(u.data) }).eq('client_id', u.client_id).eq('kind', u.kind).eq('key', u.key);
        if (up.error) throw up.error;
      } else if (u.table === 'clients') {
        handover = u;
      }
    }
    if (handover) {
      var h = (handover.data && handover.data.handover) || {};
      var old = SNAP.get(handover.k);
      var oh = old ? ((JSON.parse(old.json).handover) || {}) : {};
      var acc = {};
      Object.keys(h.acc || {}).forEach(function (x) { if (!oh.acc || oh.acc[x] !== h.acc[x]) acc[x] = h.acc[x]; });
      var accepted = h.accepted && h.accepted !== oh.accepted ? h.accepted : null;
      if (Object.keys(acc).length || accepted) {
        var rp = await sb.rpc('portal_accept_handover', { p_acc: acc, p_accepted: accepted });
        if (rp.error) throw rp.error;
      }
    }
    return false;
  }

  async function flushNow() {
    if (!LAST_DB) return;
    var cur = flatten(LAST_DB);
    var plan = { news: [], ups: [], dels: [] };
    cur.forEach(function (r, k) {
      var o = SNAP.get(k);
      if (!o) plan.news.push(r); else if (o.json !== r.json) plan.ups.push(r);
    });
    SNAP.forEach(function (o, k) { if (!cur.has(k)) plan.dels.push(o); });
    if (!plan.news.length && !plan.ups.length && !plan.dels.length) { dirty = false; onStatus('saved'); return; }
    onStatus('saving');
    try {
      var renumbered = ME && ME.isClient ? await pushPortal(plan) : await pushStaff(plan);
      SNAP = ME && ME.isClient ? mergeSnap(SNAP, cur) : cur;
      dirty = false;
      onStatus('saved');
      if (renumbered && window.toast) { window.toast('An ID was already in use, so the new record was renumbered.'); if (window.render) window.render(); }
    } catch (e) {
      if (isDenied(e)) {
        dirty = false;
        onStatus('denied');
        if (window.toast) window.toast('Your role cannot change that, so it was not saved. Reloading the latest data.');
        await refresh(true);
      } else {
        console.error('Save failed', e);
        onStatus('error');
        scheduleRetry();
      }
    }
  }

  // portal logins only sync a few kinds; remember the rest as seen so they are not retried forever
  function mergeSnap(old, cur) { return cur; }

  var retryMs = 4000;
  function scheduleRetry() {
    clearTimeout(timer);
    timer = setTimeout(function () { queueFlush(); }, retryMs);
    retryMs = Math.min(retryMs * 2, 60000);
  }
  function queueFlush() {
    flushing = flushing.then(flushNow).then(function () { retryMs = 4000; }, function () {});
    return flushing;
  }

  function save(DB) {
    LAST_DB = DB;
    dirty = true;
    if (mode === 'local') {
      clearTimeout(timer);
      timer = setTimeout(function () {
        try { localStorage.setItem(LOCAL_KEY, JSON.stringify(DB)); onStatus('saved'); } catch (e) { onStatus('error'); }
      }, 150);
      return;
    }
    onStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(queueFlush, 350);
  }

  /* ---------- refresh from the server (other people's changes) ---------- */

  async function refresh(force) {
    if (mode === 'local' || !sb) return;
    try {
      var fp = null;
      if (!force) {
        fp = await fingerprint().catch(function () { return null; });
        if (fp && fp === FP) return;            // nothing changed on the server since the last load
      } else {
        fp = await fingerprint().catch(function () { return null; });
      }
      var D = normalize(await loadAll());
      var fresh = flatten(D);
      var changed = force || fresh.size !== SNAP.size;
      if (!changed) { fresh.forEach(function (r, k) { var o = SNAP.get(k); if (!o || o.json !== r.json) changed = true; }); }
      FP = fp;                                   // taken before the download, so a change made meanwhile is picked up next time
      if (changed) {
        SNAP = fresh;
        LAST_DB = D;
        dirty = false;
        onRemote(D);
        onStatus('saved');
      }
    } catch (e) { console.warn('Refresh failed', e); }
  }

  function busyUI() {
    var a = document.activeElement, ov = document.getElementById('ov');
    return (ov && ov.classList.contains('on')) || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }

  function startPolling() {
    if (mode === 'local') return;
    // 40 to 55 seconds, randomised, so hundreds of open tabs do not all ask at the same second
    (function tick() {
      setTimeout(function () {
        if (!document.hidden && !dirty && !busyUI()) refresh(false);
        tick();
      }, 40000 + Math.random() * 15000);
    })();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !dirty && !busyUI()) refresh(false);
    });
    window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* ---------- files ---------- */

  var MAX_FILE = 25 * 1024 * 1024;
  var Files = {
    put: async function (folder, file) {
      if (mode === 'local') return '';
      if (file.size > MAX_FILE) throw new Error(file.name + ' is larger than 25 MB');
      var safe = String(file.name).replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120) || 'file';
      var path = folder + '/' + uid() + '/' + safe;
      var r = await sb.storage.from('client-files').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (r.error) throw r.error;
      return path;
    },
    url: async function (path) {
      if (mode === 'local' || !path) return '';
      var r = await sb.storage.from('client-files').createSignedUrl(path, 120);
      if (r.error) throw r.error;
      return r.data.signedUrl;
    },
    // saves the file instead of showing it; web pages (.html) can only be read this way
    download: async function (path, name) {
      if (mode === 'local' || !path) return;
      var r = await sb.storage.from('client-files').createSignedUrl(path, 120, { download: name || true });
      if (r.error) throw r.error;
      var a = document.createElement('a');
      a.href = r.data.signedUrl; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
    }
  };

  /* ---------- admin helpers (Users & access) ---------- */

  async function fnError(error) {
    try { var b = await error.context.json(); return new Error(b.message || b.error || error.message); } catch (e) { return new Error(error.message || 'Request failed'); }
  }
  var Admin = {
    inviteUser: async function (payload) {
      var r = await sb.functions.invoke('invite-user', { body: payload });
      if (r.error) throw await fnError(r.error);
      return r.data;
    },
    updateProfile: async function (id, patch) {
      var r = await sb.from('profiles').update(patch).eq('id', id);
      if (r.error) throw r.error;
    },
    sendReset: async function (email) {
      var r = await sb.auth.resetPasswordForEmail(email, { redirectTo: cfg.siteUrl || location.origin + location.pathname });
      if (r.error) throw r.error;
    },
    reloadProfiles: async function (DB) {
      var rows = await fetchAll('profiles', function (q) { return q.order('created_at').order('id'); });
      DB.users = rows.filter(function (p) { return !p.client_id; }).map(profileToUser);
      DB.clients.forEach(function (c) {
        c.portal = rows.filter(function (p) { return p.client_id === c.id; })
          .map(function (p) { return { id: p.id, name: p.name, email: p.email, role: p.client_role || 'Founder', status: p.status }; });
      });
    }
  };

  /* ---------- public API ---------- */

  window.GXStore = {
    get mode() { return mode; },
    get sb() { return sb; },
    get cfg() { return cfg; },
    set onStatus(f) { onStatus = f; },
    set onRemote(f) { onRemote = f; },
    set normalize(f) { normalize = f; },
    init: function (config) {
      cfg = config; mode = 'supabase';
      sb = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      return sb;
    },
    initLocal: function () { mode = 'local'; },
    setMe: function (me) { ME = me; },
    load: async function () {
      FP = await fingerprint().catch(function () { return null; });
      var D = normalize(await loadAll());
      SNAP = flatten(D); LAST_DB = D; dirty = false;
      return D;
    },
    loadLocal: function () {
      try { var s = localStorage.getItem(LOCAL_KEY); if (s) { var d = JSON.parse(s); if (d && d.clients) return d; } } catch (e) {}
      return null;
    },
    resetLocal: function () { try { localStorage.removeItem(LOCAL_KEY); } catch (e) {} },
    // Call after the app has applied its own defaults (ensure()) to freshly loaded data,
    // so those defaults are the baseline and are not written back as if the user had edited them.
    rebase: function (D) { SNAP = flatten(D); LAST_DB = D; dirty = false; },
    // keys of rows that differ from the last saved/loaded state (for diagnostics)
    pending: function () {
      var cur = flatten(LAST_DB), out = [];
      cur.forEach(function (r, k) { var o = SNAP.get(k); if (!o) out.push('new ' + k); else if (o.json !== r.json) out.push('changed ' + k); });
      SNAP.forEach(function (o, k) { if (!cur.has(k)) out.push('deleted ' + k); });
      return out;
    },
    save: save,
    refresh: refresh,
    startPolling: startPolling,
    flush: function () { clearTimeout(timer); return queueFlush(); },
    _flatten: flatten, _stable: stable, _buildDB: buildDB
  };
  window.GXFiles = Files;
  window.GXAdmin = Admin;
})();
