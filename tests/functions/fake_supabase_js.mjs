// Tiny in-memory stand-in for supabase-js: just the calls the whatsapp function makes.
const T = globalThis.__tables;
class Q {
  constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.ord = null; this.lim = null; }
  select() { if (this.op === 'select') this.op = 'select'; return this; }
  insert(r) { this.op = 'insert'; this.p = r; return this; }
  upsert(r, o) { this.op = 'upsert'; this.p = r; this.o = o || {}; return this; }
  update(r) { this.op = 'update'; this.p = r; return this; }
  eq(c, v) { this.f.push(r => r[c] === v); return this; }
  in(c, a) { this.f.push(r => a.includes(r[c])); return this; }
  order(c, o) { this.ord = [c, o && o.ascending === false]; return this; }
  limit(n) { this.lim = n; return this; }
  maybeSingle() { this.single = true; return this; }
  run() {
    const rows = (globalThis.__tables[this.t] ||= []);
    if (globalThis.__failInsert && this.op === 'upsert') return { data: null, error: { message: 'boom' } };
    if (this.op === 'insert' && this.t === 'agent_log' && [].concat(this.p).some(r => rows.some(x => x.wa_message_id === r.wa_message_id))) return { data: null, error: { message: 'duplicate key' } };
    if (this.op === 'insert') { const a = [].concat(this.p).map(r => ({ id: rows.length + 1, ts: new Date().toISOString(), ...r })); rows.push(...a); return { data: a, error: null }; }
    if (this.op === 'upsert') {
      const out = [];
      for (const r of [].concat(this.p)) {
        const key = this.o.onConflict; if (rows.some(x => x[key] === r[key])) continue;
        const n = { id: rows.length + 1, ...r }; rows.push(n); out.push(n);
      }
      return { data: out, error: null };
    }
    let m = rows.filter(r => this.f.every(f => f(r)));
    if (this.op === 'update') { m.forEach(r => Object.assign(r, this.p)); return { data: null, error: null }; }
    if (this.ord) { const [c, d] = this.ord; m = [...m].sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (d ? -1 : 1)); }
    if (this.lim != null) m = m.slice(0, this.lim);
    return { data: this.single ? (m[0] ?? null) : m, error: null };
  }
  then(res, rej) { return Promise.resolve(this.run()).then(res, rej); }
}
export function createClient(url, key, opts) {
  const auth = opts && opts.global && opts.global.headers && opts.global.headers.Authorization;
  const user = auth ? (globalThis.__sessions || {})[auth.replace(/^Bearer\s+/i, '')] : null;
  return {
    from: t => new Q(t),
    auth: { getUser: async () => ({ data: { user: user ? { id: user.id } : null } }) },
    rpc: async (fn, args) => fn === 'notify_secret_ok' ? { data: !!args.s && args.s === globalThis.__notifySecret } : ({ data: user ? (user.perms || {})[fn + ':' + args.page] === true : null }),
  };
}
