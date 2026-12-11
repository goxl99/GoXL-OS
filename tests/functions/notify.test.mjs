// Run: node --experimental-strip-types --import ./tests/functions/register.mjs tests/functions/notify.test.mjs
// Covers the email sender: one batch call per event, retry on Resend 429 (the cause of 54 lost emails), fallback when one
// address is refused, and the shared-secret check.
import assert from 'node:assert/strict';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', RESEND_API_KEY: 're_x' };
let handler;
globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } };
globalThis.__notifySecret = 'shh';

const reset = (clientVisible = true) => {
  globalThis.__tables = {
    notification_queue: [{ id: 1, client_id: 'c1', kind: 'task', key: 'T-001', event: 'created', actor: 'u-admin', title: 'Send balance sheet', status: 'week', client_visible: clientVisible, state: 'pending' }],
    settings: [],
    clients: [{ id: 'c1', name: 'Aspire Packaging', code: 'GXL-C-0001' }],
    profiles: [
      { id: 'u-admin', email: 'admin@goxl.in', name: 'Viraj', role: 'Super Admin', status: 'Active' },
      { id: 'u-client', email: 'fenil@aspire.in', name: 'Fenil', role: 'Client', status: 'Active', client_id: 'c1' }],
  };
};
await import('../../supabase/functions/notify/index.ts');

let script = [], calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), body: JSON.parse(init.body) });
  const r = script.shift() ?? { status: 200 };
  return new Response('{}', { status: r.status, headers: r.headers || {} });
};
const fire = (secret = 'shh') => handler(new Request('https://x/notify', { method: 'POST', headers: { 'x-notify-secret': secret, 'content-type': 'application/json' }, body: JSON.stringify({ id: 1 }) }));
const row = () => globalThis.__tables.notification_queue[0];

let pass = 0, fail = 0;
const t = async (name, fn) => { try { reset(); script = []; calls = []; await fn(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n   ' + e.message); } };

await t('two recipients go out as ONE batch request, one message each', async () => {
  await fire();
  assert.equal(calls.length, 1); assert.ok(calls[0].url.endsWith('/emails/batch'));
  assert.equal(calls[0].body.length, 2); assert.deepEqual(calls[0].body.map((m) => m.to.length), [1, 1]);
  assert.equal(row().state, 'sent'); assert.equal(row().sent_to, 2);
});
await t('a 429 is retried and the email is still sent', async () => {
  script = [{ status: 429, headers: { 'retry-after': '0.01' } }, { status: 429, headers: { 'retry-after': '0.01' } }, { status: 200 }];
  await fire();
  assert.equal(calls.length, 3); assert.equal(row().state, 'sent'); assert.equal(row().sent_to, 2);
});
await t('a refused batch falls back to one request per person', async () => {
  script = [{ status: 422 }, { status: 422 }, { status: 200 }];      // batch refused, first person refused, second accepted
  await fire();
  assert.equal(row().state, 'sent'); assert.equal(row().sent_to, 1); assert.equal(row().detail, 'resend 422');
});
await t('a single recipient skips the batch endpoint', async () => {
  reset(false); await fire();                                          // GoXL activity not visible to the client: admin copy only
  assert.equal(calls.length, 1); assert.ok(calls[0].url.endsWith('/emails')); assert.equal(row().sent_to, 1);
});
await t('rate limiting that never clears ends as failed, not stuck pending', async () => {
  script = Array.from({ length: 40 }, () => ({ status: 429, headers: { 'retry-after': '0.001' } }));
  await fire();
  assert.equal(row().state, 'failed'); assert.equal(row().detail, 'resend 429');
});
await t('wrong secret is refused and nothing is sent', async () => {
  const r = await fire('nope'); assert.equal(r.status, 401); assert.equal(calls.length, 0); assert.equal(row().state, 'pending');
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
