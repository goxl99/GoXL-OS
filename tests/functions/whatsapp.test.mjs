// Run: node --experimental-strip-types --import ./tests/functions/register.mjs tests/functions/whatsapp.test.mjs
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc',
  WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '555', WHATSAPP_APP_SECRET: 'appsecret', WHATSAPP_VERIFY_TOKEN: 'verifyme', RESEND_API_KEY: 're_x' };
let env = { ...ENV };
globalThis.Deno = { env: { get: k => env[k] }, serve: () => {} };

const reset = () => {
  globalThis.__tables = {
    whatsapp_messages: [],
    profiles: [
      { id: 'u-admin', email: 'admin@goxl.in', name: 'Viraj', role: 'Super Admin', status: 'Active' },
      { id: 'u-pm', email: 'pm@goxl.in', name: 'Sumit', role: 'Project Manager', status: 'Active' },
      { id: 'u-team', email: 'team@goxl.in', name: 'Aarya', role: 'Team Member', status: 'Active' },
      { id: 'u-client', email: 'c@c.in', name: 'Client', role: 'Client', status: 'Active' }],
    clients: [{ id: 'c1', name: 'Aspire Packaging' }],
    settings: [{ key: 'db.contacts', data: { v: { me: {}, c: { c1: { email: '', phone: '+91 98765 43210', wa: true } } } } }],
  };
  globalThis.__sessions = {
    admin: { id: 'u-admin', perms: { 'can_write:communication': true, 'can_read:communication': true } },
    pm: { id: 'u-pm', perms: { 'can_read:communication': true } },
    client: { id: 'u-client', perms: {} },
  };
};
reset();

const calls = [];
let graph = () => ({ ok: true, body: { messages: [{ id: 'wamid.OUT1' }] } });
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  if (String(url).includes('api.resend.com')) return new Response('{}', { status: 200 });
  const r = graph(String(url), init);
  return new Response(JSON.stringify(r.body), { status: r.ok ? 200 : 400 });
};

const lib = await import('../../supabase/functions/whatsapp/lib.ts');
let results = 0, failed = 0;
const t = async (name, fn) => { try { await fn(); results++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + (e && e.message)); } };

// ---------------- pure helpers
await t('numbers match on their last 10 digits', () => {
  assert.equal(lib.last10('+91 98765-43210'), '9876543210');
  assert.equal(lib.clientFor('919876543210', { c: { c1: { phone: '098765 43210' } } }), 'c1');
  assert.equal(lib.clientFor('919000000000', { c: { c1: { phone: '+91 98765 43210' } } }), null);
  assert.equal(lib.clientFor('123', { c: { c1: { phone: '123' } } }), null);
});
await t('message text for media types is a label, not a download', () => {
  assert.equal(lib.textOf({ type: 'text', text: { body: 'hi' } }), 'hi');
  assert.equal(lib.textOf({ type: 'image', image: { caption: 'bill' } }), '[Photo] bill');
  assert.equal(lib.textOf({ type: 'audio' }), '[Voice or audio message]');
  assert.equal(lib.textOf({ type: 'weird' }), '[Unsupported message type]');
});
await t('planSend: window rules', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  assert.equal(lib.planSend({ to: '919876543210', text: 'hi' }, '2026-12-11T01:00:00Z', now).ok, true);
  const closed = lib.planSend({ to: '919876543210', text: 'hi' }, '2026-12-09T01:00:00Z', now);
  assert.equal(closed.ok, false); assert.equal(closed.code, 'window_closed');
  assert.equal(lib.planSend({ to: '919876543210', text: 'hi' }, null, now).code, 'window_closed');
  assert.equal(lib.planSend({ to: '919876543210', template: 'task_reminder', params: ['Fenil', 'Balance sheet'] }, null, now).ok, true);
});
await t('planSend: validation', () => {
  assert.equal(lib.planSend({ to: '12', text: 'x' }, null).code, 'bad_number');
  assert.equal(lib.planSend({ to: '919876543210', text: '  ' }, '2026-12-11T00:00:00Z').code, 'empty');
  assert.equal(lib.planSend({ to: '919876543210', template: 'Bad Name' }, null).code, 'bad_template');
  assert.equal(lib.planSend({ to: '919876543210', template: 'ok_name', lang: 'english' }, null).code, 'bad_lang');
  assert.equal(lib.planSend({ to: '919876543210', template: 'ok_name', params: [''] }, null).code, 'bad_params');
  const p = lib.planSend({ to: '+91 98765 43210', template: 'ok_name', lang: 'en_US', params: ['a\n\nb'] }, null);
  assert.equal(p.payload.template.components[0].parameters[0].text, 'a b'); assert.equal(p.to, '919876543210');
});
await t('late "delivered" never undoes "read"', () => {
  assert.ok(!lib.lowerThan('delivered').includes('read'));
  assert.ok(lib.lowerThan('failed').includes('read'));
});

// ---------------- the function
const { handler } = await import('../../supabase/functions/whatsapp/index.ts');
const sign = (raw, secret = 'appsecret') => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
const hook = (obj, hdr) => { const raw = JSON.stringify(obj); return handler(new Request('https://x.supabase.co/functions/v1/whatsapp/webhook', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': hdr ?? sign(raw) } })); };
const incoming = (id, text, from = '919876543210') => ({ entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: 'Fenil Shah' } }], messages: [{ id, from, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] });
const post = (route, body, token) => handler(new Request('https://x.supabase.co/functions/v1/whatsapp/' + route, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }));

await t('webhook check: right token returns the challenge, wrong token is refused', async () => {
  const u = (tok) => new Request(`https://x.supabase.co/functions/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${tok}&hub.challenge=1234`);
  const ok = await handler(u('verifyme')); assert.equal(ok.status, 200); assert.equal(await ok.text(), '1234');
  assert.equal((await handler(u('nope'))).status, 403);
});
await t('webhook rejects unsigned and wrongly signed calls and stores nothing', async () => {
  const b = incoming('wamid.1', 'hello');
  assert.equal((await hook(b, 'sha256=' + 'a'.repeat(64))).status, 401);
  assert.equal((await hook(b, '')).status, 401);
  assert.equal((await hook(b, sign(JSON.stringify(b), 'other-secret'))).status, 401);
  assert.equal(__tables.whatsapp_messages.length, 0);
});
await t('incoming message is stored once and the team is told without the text', async () => {
  calls.length = 0;
  assert.equal((await hook(incoming('wamid.A', 'will meet tomorrow'))).status, 200);
  const m = __tables.whatsapp_messages;
  assert.equal(m.length, 1); assert.equal(m[0].body, 'will meet tomorrow'); assert.equal(m[0].direction, 'in'); assert.equal(m[0].wa_id, '919876543210'); assert.equal(m[0].profile_name, 'Fenil Shah');
  const calls_ = calls.filter(c => c.url.includes('resend'));
  assert.equal(calls_.length, 1, 'the team copies go out as one batch request');
  const mails = JSON.parse(calls_[0].init.body);
  assert.equal(mails.length, 2, 'Super Admin and Project Manager only, one message each');
  assert.match(mails[0].subject, /Aspire Packaging/); assert.ok(!mails[0].html.includes('will meet tomorrow'));
  assert.deepEqual(mails.map(m => m.to[0]).sort(), ['admin@goxl.in', 'pm@goxl.in']);
});
await t('Meta retrying the same message does not duplicate it or email again', async () => {
  calls.length = 0;
  assert.equal((await hook(incoming('wamid.A', 'will meet tomorrow'))).status, 200);
  assert.equal(__tables.whatsapp_messages.length, 1);
  assert.equal(calls.filter(c => c.url.includes('resend')).length, 0);
});
await t('a storage failure makes Meta retry later (500), not lose the message', async () => {
  globalThis.__failInsert = true;
  assert.equal((await hook(incoming('wamid.F', 'x'))).status, 500);
  globalThis.__failInsert = false;
});
await t('unknown number is still stored (matched later by Contacts)', async () => {
  await hook(incoming('wamid.U', 'who is this', '911111111111'));
  assert.ok(__tables.whatsapp_messages.some(m => m.wa_id === '911111111111'));
});
await t('delivery receipts update status and never go backwards', async () => {
  __tables.whatsapp_messages.push({ id: 99, wa_id: '919876543210', direction: 'out', wa_message_id: 'wamid.O', status: 'sent', body: 'x' });
  const st = (s) => ({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.O', status: s }] } }] }] });
  await hook(st('read')); await hook(st('delivered'));
  assert.equal(__tables.whatsapp_messages.find(m => m.wa_message_id === 'wamid.O').status, 'read');
  await hook({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.O', status: 'failed', errors: [{ title: 'Undeliverable' }] }] } }] }] });
  const o = __tables.whatsapp_messages.find(m => m.wa_message_id === 'wamid.O'); assert.equal(o.status, 'failed'); assert.equal(o.error, 'Undeliverable');
});
await t('photo and voice messages are stored as labels', async () => {
  await hook({ entry: [{ changes: [{ value: { messages: [{ id: 'wamid.P', from: '919876543210', timestamp: '1', type: 'image', image: { caption: 'bill' } }] } }] }] });
  assert.equal(__tables.whatsapp_messages.find(m => m.wa_message_id === 'wamid.P').body, '[Photo] bill');
});

await t('/send needs a login, edit access and a staff profile', async () => {
  assert.equal((await post('send', { to: '919876543210', text: 'hi' })).status, 401);
  assert.equal((await post('send', { to: '919876543210', text: 'hi' }, 'nobody')).status, 401);
  assert.equal((await post('send', { to: '919876543210', text: 'hi' }, 'pm')).status, 403, 'view-only role');
  assert.equal((await post('send', { to: '919876543210', text: 'hi' }, 'client')).status, 401, 'portal logins are never staff');
});
await t('/send replies within 24h: correct Cloud API call, stored as sent', async () => {
  calls.length = 0;
  const r = await post('send', { to: '+91 98765 43210', text: 'See you tomorrow' }, 'admin');
  assert.equal(r.status, 200);
  const g = calls.find(c => c.url.includes('graph.facebook.com'));
  assert.equal(g.url, 'https://graph.facebook.com/v23.0/555/messages');
  assert.equal(g.init.headers.authorization, 'Bearer tok');
  const p = JSON.parse(g.init.body); assert.equal(p.to, '919876543210'); assert.equal(p.text.body, 'See you tomorrow'); assert.equal(p.messaging_product, 'whatsapp');
  const row = __tables.whatsapp_messages.find(m => m.wa_message_id === 'wamid.OUT1');
  assert.equal(row.direction, 'out'); assert.equal(row.status, 'sent'); assert.equal(row.sent_by, 'u-admin');
});
await t('/send refuses free text after 24h but allows a template', async () => {
  __tables.whatsapp_messages = __tables.whatsapp_messages.filter(m => m.direction !== 'in' || m.wa_id !== '919876543210');
  calls.length = 0;
  const r = await post('send', { to: '919876543210', text: 'late' }, 'admin');
  assert.equal(r.status, 409); assert.equal((await r.json()).code, 'window_closed');
  assert.equal(calls.filter(c => c.url.includes('graph')).length, 0, 'nothing sent to Meta');
  graph = () => ({ ok: true, body: { messages: [{ id: 'wamid.T1' }] } });
  const t2 = await post('send', { to: '919876543210', template: 'task_reminder', lang: 'en', params: ['Fenil', 'Balance sheet'] }, 'admin');
  assert.equal(t2.status, 200);
  const p = JSON.parse(calls.find(c => c.url.includes('graph')).init.body);
  assert.equal(p.type, 'template'); assert.equal(p.template.name, 'task_reminder'); assert.equal(p.template.components[0].parameters.length, 2);
});
await t("/send shows Meta's problem in plain words and stores nothing", async () => {
  await hook(incoming('wamid.W', 'hi'));
  const before = __tables.whatsapp_messages.length;
  graph = () => ({ ok: false, body: { error: { code: 190, message: 'Invalid OAuth' } } });
  const r = await post('send', { to: '919876543210', text: 'x' }, 'admin');
  assert.equal(r.status, 502); assert.match((await r.json()).message, /token/i);
  assert.equal(__tables.whatsapp_messages.length, before);
  graph = () => ({ ok: true, body: { messages: [{ id: 'wamid.OUT1' }] } });
});
await t('/status says what is missing, never the values; staff only', async () => {
  const r = await post('status', {}, 'pm'); assert.equal(r.status, 200);
  const d = await r.json(); assert.equal(d.sending, true); assert.equal(d.receiving, true); assert.deepEqual(d.missing, []);
  assert.equal(d.webhook, 'https://x.supabase.co/functions/v1/whatsapp/webhook');
  const text = JSON.stringify(d); for (const s of ['tok', 'appsecret', 'verifyme']) assert.ok(!text.includes(s), 'leaked ' + s);
  assert.equal((await post('status', {})).status, 401);
  assert.equal((await post('status', {}, 'client')).status, 401);
});
await t('unknown routes and wrong methods are refused', async () => {
  assert.equal((await post('nope', {}, 'admin')).status, 404);
  assert.equal((await handler(new Request('https://x.supabase.co/functions/v1/whatsapp/send'))).status, 405);
});

// ---------------- not configured (separate module instance, empty secrets)
env = { ...ENV, WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '', WHATSAPP_APP_SECRET: '', WHATSAPP_VERIFY_TOKEN: '' };
reset();
const bare = await import('../../supabase/functions/whatsapp/index.ts?bare');
await t('before the secrets exist: sending says so, the webhook accepts nothing, status lists what is missing', async () => {
  const call = (route, body, tok) => bare.handler(new Request('https://x.supabase.co/functions/v1/whatsapp/' + route, { method: 'POST', body: JSON.stringify(body), headers: { authorization: 'Bearer ' + tok } }));
  const s = await call('send', { to: '919876543210', text: 'x' }, 'admin'); assert.equal(s.status, 503); assert.equal((await s.json()).code, 'not_configured');
  const raw = JSON.stringify(incoming('wamid.Z', 'x'));
  assert.equal((await bare.handler(new Request('https://x.supabase.co/functions/v1/whatsapp/webhook', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw, '') } }))).status, 401);
  assert.equal((await bare.handler(new Request('https://x.supabase.co/functions/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=1'))).status, 403);
  const d = await (await call('status', {}, 'admin')).json(); assert.equal(d.sending, false); assert.equal(d.missing.length, 4);
});

console.log(`\n${results} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
