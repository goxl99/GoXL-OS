// In-memory stand-in for @supabase/supabase-js, used by the browser tests. Serves vendor/supabase.js.
(function () {
  const seed = window.__FAKE_SEED || { clients: [], client_items: [], org_items: [], settings: [], profiles: [] };
  const tables = JSON.parse(JSON.stringify(seed));
  const users = window.__FAKE_USERS || {};              // email -> { id, password }
  const pk = { clients: ['id'], client_items: ['client_id','kind','key'], org_items: ['kind','key'], settings: ['key'], profiles: ['id'], vision_boards: ['user_id'] };
  let seq = 1000, clk = 0, session = null; const stamp = () => new Date(1.8e12 + (++clk) * 1000).toISOString(); const calls = [];
  try { session = JSON.parse(sessionStorage.getItem('fake-session')); } catch (e) {}
  function builder(name) {
    const st = { op: 'select', filters: [], rows: null, patch: null, single: false };
    const api = {
      select(_c, o) { if (o && o.head) st.head = true; if (o && o.count) st.count = true; return api; }, order(c, o) { if (c === 'updated_at') st.ord = !(o && o.ascending === false); return api; }, limit(n) { st.lim = n; return api; }, is(c, v) { st.filters.push(r => v === null ? r[c] == null : r[c] === v); return api; }, range(a, b) { st.range = [a, b]; return api; },
      eq(c, v) { st.filters.push(r => r[c] === v); return api; },
      in(c, vs) { st.filters.push(r => vs.includes(r[c])); return api; },
      like() { return api; },
      maybeSingle() { st.single = true; return api; }, single() { st.single = true; return api; },
      insert(rows) { st.op = 'insert'; st.rows = [].concat(rows); return api; },
      upsert(rows) { st.op = 'upsert'; st.rows = [].concat(rows); return api; },
      update(p) { st.op = 'update'; st.patch = p; return api; },
      delete() { st.op = 'delete'; return api; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); }
    };
    function run() {
      if (name === 'whatsapp_messages' && window.__NO_WA) return { data: null, error: { code: 'PGRST205', message: 'Could not find the table public.whatsapp_messages in the schema cache' } };
      const t = (tables[name] = tables[name] || []), hit = () => t.filter(r => st.filters.every(f => f(r)));
      calls.push({ table: name, op: st.op });
      if (st.op === 'select') {
        let rows = JSON.parse(JSON.stringify(hit()));
        const total = rows.length;
        if (st.ord !== undefined) rows.sort((a, b) => String(a.updated_at || '').localeCompare(String(b.updated_at || '')) * (st.ord ? 1 : -1));
        if (st.range) rows = rows.slice(st.range[0], st.range[1] + 1);
        if (st.lim) rows = rows.slice(0, st.lim);
        if (st.head) return { data: null, count: total, error: null };
        const out = { data: st.single ? (rows[0] || null) : rows, error: null };
        if (st.count) out.count = total;
        return out;
      }
      if (st.op === 'insert') { st.rows.forEach(r => t.push({ ...(name === 'announcements' ? { id: 'ann' + (seq + 1), created_at: stamp() } : {}), ...JSON.parse(JSON.stringify(r)), seq: ++seq, updated_at: stamp() })); return { error: null }; }
      if (st.op === 'upsert') { st.rows.forEach(r => { const i = t.findIndex(x => pk[name].every(c => x[c] === r[c])); const c = JSON.parse(JSON.stringify(r)); if (i >= 0) t[i] = { ...t[i], ...c, updated_at: stamp() }; else t.push({ ...c, seq: ++seq, updated_at: stamp() }); }); return { error: null }; }
      if (st.op === 'update') { hit().forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.patch)), { updated_at: stamp() })); return { error: null }; }
      if (st.op === 'delete') { const h = new Set(hit()); tables[name] = t.filter(r => !h.has(r)); return { error: null }; }
    }
    return api;
  }
  const client = {
    from: builder,
    rpc: async (n, a) => { calls.push({ rpc: n, args: a }); if (n === 'attendance_save' && session) { const t = (tables.attendance = tables.attendance || []); const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()); let r = t.find(x => x.user_id === session.user.id && x.day === day); if (!r) t.push(r = { user_id: session.user.id, day, check_in: new Date().toISOString(), check_out: null, note: '', files: [] }); if (a && a.p_note != null) r.note = a.p_note; if (a && a.p_files) r.files = a.p_files; if (a && a.p_out != null) r.check_out = a.p_out ? new Date().toISOString() : null; return { data: r, error: null }; } if (n === 'wa_mark_read') (tables.whatsapp_messages || []).forEach(m => { if (m.wa_id === a.p_wa && m.direction === 'in' && !m.read_at) m.read_at = new Date().toISOString(); }); if (n === 'activate_me') tables.profiles.forEach(p => { if (session && p.id === session.user.id && p.status === 'Invited') p.status = 'Active'; }); if (n === 'clear_must_change_password') tables.profiles.forEach(p => { if (session && p.id === session.user.id) p.must_change_password = false; }); return { error: null }; },
    functions: { invoke: async (n, o) => { calls.push({ fn: n, body: o.body }); return { data: { ok: true }, error: null }; } },
    storage: { from: () => ({ upload: async (path) => { calls.push({ upload: path }); return { error: null }; }, createSignedUrl: async (p) => ({ data: { signedUrl: 'https://example.invalid/' + p }, error: null }) }) },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async ({ email, password }) => {
        const u = users[String(email).toLowerCase()];
        if (!u || u.password !== password) return { data: null, error: { message: 'Invalid login credentials' } };
        session = { access_token: 'tok', user: { id: u.id, email } }; sessionStorage.setItem('fake-session', JSON.stringify(session));
        return { data: { session }, error: null };
      },
      updateUser: async ({ password }) => { calls.push({ setPassword: password.length }); return { data: {}, error: null }; },
      resetPasswordForEmail: async (e) => { calls.push({ reset: e }); return { error: null }; },
      signOut: async () => { session = null; sessionStorage.removeItem('fake-session'); return { error: null }; },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    }
  };
  window.__fake = { tables, calls };
  window.supabase = { createClient: () => client };
})();
