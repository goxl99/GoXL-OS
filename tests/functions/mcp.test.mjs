// Run: node --experimental-strip-types --import ./tests/functions/register.mjs tests/functions/mcp.test.mjs
// The Claude connector: WhatsApp tools (read the inbox, read a thread, send / reply) run as the signed-in person.
import assert from 'node:assert/strict';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' };
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { globalThis.__mcp = h; } };

const now = Date.now(), ago = ms => new Date(now - ms).toISOString(), H = 3600 * 1000;
globalThis.__tables = {
  profiles: [
    { id: 'u-admin', role: 'Super Admin', status: 'Active' },
    { id: 'u-client', role: 'Client', status: 'Active' }],
  clients: [{ id: 'c1', name: 'Asha Foods' }],
  settings: [{ key: 'db.contacts', data: { v: { c: { c1: { phone: '+91 98765 43210' } } } } }],
  org_items: [{ kind: 'comm', key: 'k1', data: { ch: 'Email', to: 'Asha', sub: 'Welcome' }, seq: 1 }],
  whatsapp_messages: [
    { wa_id: '919876543210', direction: 'in', body: 'Hello, sending the file today', kind: 'text', profile_name: 'Asha', status: 'received', read_at: null, ts: ago(5 * H) },
    { wa_id: '919876543210', direction: 'out', body: 'Great, thank you', kind: 'text', profile_name: null, status: 'read', read_at: null, ts: ago(4 * H) },
    { wa_id: '919876543210', direction: 'in', body: 'will meet tomorrow', kind: 'text', profile_name: 'Asha', status: 'received', read_at: null, ts: ago(0.5 * H) },
    { wa_id: '911111111111', direction: 'out', body: 'We replied last', kind: 'text', profile_name: null, status: 'sent', read_at: null, ts: ago(2 * H) },
    { wa_id: '911111111111', direction: 'in', body: 'Is this GoXL?', kind: 'text', profile_name: 'Rahul', status: 'received', read_at: ago(3 * H), ts: ago(3 * H) },
    { wa_id: '922222222222', direction: 'in', body: 'old message', kind: 'text', profile_name: 'Old', status: 'received', read_at: ago(70 * H), ts: ago(72 * H) },
  ],
};
globalThis.__sessions = { admin: { id: 'u-admin', perms: {} }, client: { id: 'u-client', perms: {} } };

const sent = [];
let waReply = () => ({ status: 200, body: { ok: true, id: 'wamid.X1' } });
globalThis.fetch = async (url, init) => {
  sent.push({ url: String(url), init });
  const r = waReply(JSON.parse(init.body));
  return new Response(JSON.stringify(r.body), { status: r.status });
};

await import('../../supabase/functions/mcp/index.ts');
const call = (token, method, params) => globalThis.__mcp(new Request('https://x.supabase.co/functions/v1/mcp', {
  method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
const tool = async (token, name, args) => { const r = await (await call(token, 'tools/call', { name, arguments: args })).json(); return { err: r.result?.isError, out: r.result?.content?.[0]?.text, raw: r }; };

let results = 0, failed = 0;
const t = async (name, fn) => { try { await fn(); results++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + (e && e.message)); } };

await t('the WhatsApp tools are listed', async () => {
  const r = await (await call('admin', 'tools/list', {})).json();
  const names = r.result.tools.map(x => x.name);
  for (const n of ['list_whatsapp_chats', 'get_whatsapp_thread', 'send_whatsapp']) assert.ok(names.includes(n), n);
  assert.ok(/exact text|approved/i.test(r.result.tools.find(x => x.name === 'send_whatsapp').description), 'send tool must say to get approval first');
});
await t('client-portal logins are still refused', async () => {
  assert.equal((await call('client', 'tools/list', {})).status, 403);
});
await t('list_whatsapp_chats: newest first, matched to the client, unread and window', async () => {
  const { out } = await tool('admin', 'list_whatsapp_chats', {});
  const L = JSON.parse(out);
  assert.deepEqual(L.map(c => c.wa_id), ['919876543210', '911111111111', '922222222222']);
  const a = L[0]; assert.equal(a.client, 'Asha Foods'); assert.equal(a.client_id, 'c1'); assert.equal(a.unread, 2);
  assert.equal(a.awaiting_reply, true); assert.equal(a.window_open, true); assert.equal(a.last_text, 'will meet tomorrow');
  assert.equal(L[1].awaiting_reply, false); assert.equal(L[1].name, 'Rahul'); assert.equal(L[1].window_open, true);
  assert.equal(L[2].window_open, false); assert.equal(L[2].unread, 0);
});
await t('list_whatsapp_chats: only the ones waiting for an answer', async () => {
  const L = JSON.parse((await tool('admin', 'list_whatsapp_chats', { awaiting_reply_only: true })).out);
  assert.deepEqual(L.map(c => c.wa_id), ['919876543210', '922222222222']);
  assert.equal(JSON.parse((await tool('admin', 'list_whatsapp_chats', { limit: 1 })).out).length, 1);
});
await t('get_whatsapp_thread: oldest first, last N, number checked', async () => {
  const L = JSON.parse((await tool('admin', 'get_whatsapp_thread', { wa_id: '+91 98765 43210' })).out);
  assert.deepEqual(L.map(m => m.body), ['Hello, sending the file today', 'Great, thank you', 'will meet tomorrow']);
  assert.deepEqual(JSON.parse((await tool('admin', 'get_whatsapp_thread', { wa_id: '919876543210', limit: 1 })).out).map(m => m.body), ['will meet tomorrow']);
  const bad = await tool('admin', 'get_whatsapp_thread', { wa_id: '12' }); assert.equal(bad.err, true);
});
await t('send_whatsapp: goes through the app\'s own send function with the person\'s token', async () => {
  sent.length = 0;
  const { out, err } = await tool('admin', 'send_whatsapp', { to: '+91 98765 43210', text: '  Thanks Asha, see you tomorrow.  ' });
  assert.ok(!err, out);
  assert.deepEqual(JSON.parse(out), { sent: true, to: '919876543210', message_id: 'wamid.X1' });
  assert.equal(sent.length, 1); assert.equal(sent[0].url, 'https://x.supabase.co/functions/v1/whatsapp/send');
  assert.equal(sent[0].init.headers.authorization, 'Bearer admin'); assert.equal(sent[0].init.headers.apikey, 'anon');
  assert.deepEqual(JSON.parse(sent[0].init.body), { to: '+91 98765 43210', text: 'Thanks Asha, see you tomorrow.' });
});
await t('send_whatsapp: a template with variables', async () => {
  sent.length = 0;
  const { err, out } = await tool('admin', 'send_whatsapp', { to: '919876543210', template: 'task_reminder', params: ['Asha', 'Balance sheet'] });
  assert.ok(!err, out);
  assert.deepEqual(JSON.parse(sent[0].init.body), { to: '919876543210', template: 'task_reminder', lang: 'en', params: ['Asha', 'Balance sheet'] });
});
await t('send_whatsapp: the function\'s refusal (24-hour rule, no access) reaches Claude and nothing is claimed as sent', async () => {
  waReply = () => ({ status: 409, body: { code: 'window_closed', message: 'This person has not written to you in the last 24 hours, so WhatsApp only allows an approved template message.' } });
  const r = await tool('admin', 'send_whatsapp', { to: '922222222222', text: 'hello' });
  assert.equal(r.err, true); assert.match(r.out, /24 hours/);
  waReply = () => ({ status: 403, body: { message: 'Your role cannot send messages.' } });
  const r2 = await tool('admin', 'send_whatsapp', { to: '919876543210', text: 'hello' });
  assert.equal(r2.err, true); assert.match(r2.out, /cannot send/);
  waReply = () => ({ status: 200, body: { ok: true, id: 'wamid.X1' } });
});
await t('send_whatsapp: unreachable function says nothing was sent', async () => {
  const keep = globalThis.fetch; globalThis.fetch = async () => { throw new Error('net'); };
  const r = await tool('admin', 'send_whatsapp', { to: '919876543210', text: 'hello' });
  globalThis.fetch = keep; assert.equal(r.err, true); assert.match(r.out, /Nothing was sent/);
});
await t('communication log can be read as org items', async () => {
  const r = await tool('admin', 'list_org_items', { kind: 'comm' }); assert.ok(!r.err, r.out);
  assert.equal(JSON.parse(r.out)[0].data.sub, 'Welcome');
});

console.log(`\n${results} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
