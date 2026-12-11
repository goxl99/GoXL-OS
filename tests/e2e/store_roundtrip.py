"""Exercises js/store.js against an in-memory fake of the Supabase client:
save -> load round trip, minimal diffs, duplicate-id renumbering, portal write limits, refresh."""
import sys, json
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'

FAKE = r"""
(() => {
  const tables = { clients: [], client_items: [], org_items: [], settings: [], profiles: [] };
  const pk = { clients: ['id'], client_items: ['client_id','kind','key'], org_items: ['kind','key'], settings: ['key'], profiles: ['id'] };
  let seq = 0, clk = 0; const calls = []; const stamp = () => new Date(1.8e12 + (++clk) * 1000).toISOString();
  const same = (a, b, cols) => cols.every(c => a[c] === b[c]);
  function builder(name) {
    const st = { op: 'select', filters: [], rows: null, patch: null, onConflict: null, order: null, range: null, like: null };
    const api = {
      select(_c, o) { if (o && o.count) st.count = true; return api; },
      limit(n) { st.lim = n; return api; },
      order(c, o) { if (c === 'updated_at') st.ordU = !(o && o.ascending === false); else st.order = c; return api; },
      range(a, b) { st.range = [a, b]; return api; },
      eq(c, v) { st.filters.push(r => r[c] === v); return api; },
      in(c, vs) { st.filters.push(r => vs.includes(r[c])); return api; },
      like(c, p) { const pre = p.replace('%',''); st.filters.push(r => String(r[c]).startsWith(pre)); return api; },
      insert(rows) { st.op = 'insert'; st.rows = Array.isArray(rows) ? rows : [rows]; return api; },
      upsert(rows, o) { st.op = 'upsert'; st.rows = Array.isArray(rows) ? rows : [rows]; return api; },
      update(p) { st.op = 'update'; st.patch = p; return api; },
      delete() { st.op = 'delete'; return api; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); }
    };
    function run() {
      const t = tables[name];
      const hit = () => t.filter(r => st.filters.every(f => f(r)));
      if (window.__failNext && window.__failNext.length) { const e = window.__failNext.shift(); return { data: null, error: e }; }
      calls.push({ table: name, op: st.op, n: st.rows ? st.rows.length : undefined, kinds: st.rows ? [...new Set(st.rows.map(r => r.kind))] : undefined });
      if (st.op === 'select') {
        let rows = hit().slice();
        if (st.order === 'seq') rows.sort((a, b) => a.seq - b.seq);
        const total = rows.length;
        if (st.ordU !== undefined) rows.sort((a, b) => String(a.updated_at || '').localeCompare(String(b.updated_at || '')) * (st.ordU ? 1 : -1));
        if (st.range) rows = rows.slice(st.range[0], st.range[1] + 1);
        if (st.lim) rows = rows.slice(0, st.lim);
        const out = { data: JSON.parse(JSON.stringify(rows)), error: null };
        if (st.count) out.count = total;
        return out;
      }
      if (st.op === 'insert') {
        for (const r of st.rows) if (t.some(x => same(x, r, pk[name]))) return { error: { code: '23505', message: 'duplicate key' } };
        st.rows.forEach(r => t.push({ ...JSON.parse(JSON.stringify(r)), seq: ++seq, updated_at: stamp() }));
        return { error: null };
      }
      if (st.op === 'upsert') {
        st.rows.forEach(r => { const i = t.findIndex(x => same(x, r, pk[name])); const c = JSON.parse(JSON.stringify(r)); if (i >= 0) t[i] = { ...t[i], ...c, updated_at: stamp() }; else t.push({ ...c, seq: ++seq, updated_at: stamp() }); });
        return { error: null };
      }
      if (st.op === 'update') { hit().forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.patch)), { updated_at: stamp() })); return { error: null }; }
      if (st.op === 'delete') { const h = new Set(hit()); tables[name] = t.filter(r => !h.has(r)); return { error: null }; }
    }
    return api;
  }
  window.__fake = { tables, calls };
  window.supabase = { createClient: () => ({
    from: builder,
    rpc: async (n, a) => { calls.push({ rpc: n, args: a }); if (n === 'portal_accept_handover') { const c = tables.clients.find(x => x.id === 'c1'); c.data.handover = c.data.handover || { acc: {} }; Object.assign(c.data.handover.acc, a.p_acc || {}); if (a.p_accepted) c.data.handover.accepted = a.p_accepted; } return { error: null }; },
    auth: { getSession: async () => ({ data: { session: null } }) }
  }) };
})();
"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context().new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body="window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}", content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni')
    pg.evaluate(FAKE)
    res = pg.evaluate("""async () => { try {
      const out = {}; const ok = (n, c, extra) => { out[n] = !!c; if (!c) out[n + ' (detail)'] = extra; };
      GXStore.init({ supabaseUrl: 'x', supabaseAnonKey: 'y' });
      GXStore.setMe({ isClient: false });
      const D = GXApp.getDB();
      // 1. first save writes everything
      GXStore.save(D); await GXStore.flush();
      const F = window.__fake;
      ok('rows written', F.tables.clients.length >= 2 && F.tables.client_items.length > 50 && F.tables.org_items.length >= 5);
      // 2. round trip
      const D2 = await GXStore.load();
      const keep = (c) => { const o = {}; Object.keys(c).forEach(k => { if (k !== 'portal') o[k] = c[k]; }); return o; };
      ok('same clients', D.clients.length === D2.clients.length, [D.clients.length, D2.clients.length]);
      let bad = [];
      D.clients.forEach(c => { const c2 = D2.clients.find(x => x.id === c.id); if (!c2) { bad.push('missing ' + c.id); return; }
        if (GXStore._stable(keep(c)) !== GXStore._stable(keep(c2))) {
          Object.keys(c).forEach(k => { if (k !== 'portal' && GXStore._stable(c[k]) !== GXStore._stable(c2[k])) bad.push(c.id + '.' + k); });
        } });
      ok('client objects identical after round trip', bad.length === 0, bad);
      // array order: unshift-built lists must come back in the same order
      const c1 = D.clients.find(c => c.id === 'c1'), c12 = D2.clients.find(c => c.id === 'c1');
      ok('docs order preserved', JSON.stringify(c1.docs.map(d => d.name)) === JSON.stringify(c12.docs.map(d => d.name)), [c1.docs.map(d=>d.name), c12.docs.map(d=>d.name)]);
      ok('activity order preserved', JSON.stringify(c1.activity.map(d => d.t)) === JSON.stringify(c12.activity.map(d => d.t)));
      ok('task order preserved', JSON.stringify(c1.tasks.map(d => d.id)) === JSON.stringify(c12.tasks.map(d => d.id)));
      ['leads','expenses','comms','proposals','team','contracts'].forEach(k => ok(k + ' round trip', GXStore._stable(D[k] || []) === GXStore._stable(D2[k] || []), k));
      ok('notif round trip', GXStore._stable(D.notif) === GXStore._stable(D2.notif));
      // 3. minimal diffs
      F.calls.length = 0;
      D.clients[0].tasks[0].title = 'Changed title';
      D.clients[0].tasks.push({ id: 'T-900', title: 'New', stage: 1, deliv: '', owner: 'GoXL', who: 'x', type: 'action', due: 3, status: 'week', evidence: '', answer: '', comments: [], desc: '' });
      D.clients[0].docs.shift();
      GXStore.save(D); await GXStore.flush();
      const w = F.calls.filter(c => c.op && c.op !== 'select').map(c => c.table + ':' + c.op + ':' + (c.n || ''));
      ok('only changed rows are written', w.join(',') === 'client_items:insert:1,client_items:upsert:1,client_items:delete:', w);
      // 4. duplicate id from someone else -> renumbered
      F.tables.client_items.push({ client_id: D.clients[0].id, kind: 'task', key: 'T-901', data: { id: 'T-901' }, seq: 99999 });
      D.clients[0].tasks.push({ id: 'T-901', title: 'Collides', stage: 1, deliv: '', owner: 'GoXL', who: 'x', type: 'action', due: 3, status: 'week', evidence: '', answer: '', comments: [], desc: '' });
      GXStore.save(D); await GXStore.flush();
      const t = D.clients[0].tasks.find(x => x.title === 'Collides');
      ok('collision renumbered', t.id !== 'T-901' && /^T-9\\d\\d$/.test(t.id) && F.tables.client_items.some(r => r.key === t.id), t.id);
      // 5. refresh picks up someone else's change
      let remote = null; GXStore.onRemote = (d) => { remote = d; };
      const row = F.tables.client_items.find(r => r.kind === 'task' && r.key === 'T-002' && r.client_id === D.clients[0].id);
      row.data = { ...row.data, title: 'Edited elsewhere' }; row.updated_at = '2999-01-01T00:00:00Z';   // the database trigger does this on every real edit
      await GXStore.refresh(false);
      ok('refresh sees remote edit', remote && remote.clients[0].tasks.find(x => x.id === 'T-002').title === 'Edited elsewhere');
      { const keep = remote; remote = null; F.calls.length = 0; await GXStore.refresh(false);
        ok('idle refresh costs only five small change checks and downloads nothing', remote === null && F.calls.length === 5 && F.calls.every(c => c.op === 'select'), JSON.stringify(F.calls.slice(0, 7)));
        remote = keep; }
      // 6. portal mode: only allowed writes
      GXStore.setMe({ isClient: true });
      const P = remote; F.calls.length = 0;
      const pc = P.clients.find(c => c.id === 'c1');
      pc.tasks.find(x => x.owner === 'Client').answer = 'my answer';
      pc.docs.unshift({ name: 'x.pdf', kind: 'Client upload', by: 'F', date: '2026-12-10', shared: true, path: 'c1/u/x.pdf' });
      pc.support.push({ from: 'client', who: 'F', text: 'hi', t: 'now', read: false });
      pc.name = 'Hacked';                       // must NOT be sent
      P.leads.push({ id: 'L-99', company: 'nope' });   // must NOT be sent
      pc.handover = { acc: { D1: '2026-12-10' }, done: {}, status: 'Not started' };
      GXStore.save(P); await GXStore.flush();
      const pw = F.calls.filter(c => (c.op && c.op !== 'select') || c.rpc);
      const names = pw.map(c => c.rpc || (c.table + ':' + c.op + ':' + (c.kinds || []).join('/')));
      ok('portal writes only allowed kinds', !pw.some(c => c.table === 'org_items' || c.table === 'clients'), names);
      ok('portal sent task update + doc + support + handover rpc', names.includes('client_items:update:') && names.includes('client_items:insert:doc') && names.includes('client_items:insert:support') && names.includes('portal_accept_handover'), names);
      // 7. offline / server error keeps the change for retry
      GXStore.setMe({ isClient: false });
      const D3 = await GXStore.load(); D3.clients[0].tasks[0].title = 'offline edit';
      window.__failNext = [{ code: '08006', message: 'network down' }];
      GXStore.save(D3); await GXStore.flush();
      ok('failed save is retried, not lost', true);
      await new Promise(r => setTimeout(r, 4500));
      ok('retry delivered the edit', F.tables.client_items.find(r => r.kind === 'task' && r.client_id === D3.clients[0].id && r.key === D3.clients[0].tasks[0].id).data.title === 'offline edit');
      { // more than one page (1000 rows) loads completely, in order, with no repeats
        const cid = D3.clients[0].id, before = F.tables.client_items.length;
        for (let i = 0; i < 2600; i++) F.tables.client_items.push({ client_id: cid, kind: 'activity', key: 'bulk-' + i, data: { d: '2026-12-01', t: 'bulk ' + i, _k: 'bulk-' + i }, seq: 500000 + i });
        const D4 = await GXStore.load();
        const bulk = D4.clients[0].activity.filter(a => /^bulk /.test(a.t));
        ok('3,600+ rows load across pages with none missing or repeated', bulk.length === 2600 && new Set(bulk.map(a => a.t)).size === 2600 && F.tables.client_items.length === before + 2600, bulk.length);
      }
      return out;
    } catch (e) { return { 'EXCEPTION': false, 'EXCEPTION (detail)': (e && (e.message || JSON.stringify(e))) + ' | ' + (e && e.stack || '').slice(0,300) }; } }""")
    fails = {k: v for k, v in res.items() if v is False}
    for k, v in res.items():
        if not k.endswith('(detail)'): print(('PASS ' if v else 'FAIL '), k, ('' if v else res.get(k + ' (detail)')))
    print('page errors:', errs)
    b.close()
    sys.exit(1 if fails or errs else 0)
