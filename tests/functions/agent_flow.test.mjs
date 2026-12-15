// Run: node --experimental-strip-types --import ./tests/functions/register.mjs tests/functions/agent_flow.test.mjs
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import { istToMs } from '../../supabase/functions/whatsapp/agent.ts';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '555',
  WHATSAPP_APP_SECRET: 'appsecret', WHATSAPP_VERIFY_TOKEN: 'v', WHATSAPP_ALERT_NUMBERS: '9687033999', ANTHROPIC_API_KEY: 'sk-test', GOOGLE_CLIENT_SECRET: 'gs' };
globalThis.Deno = { env: { get: k => ENV[k] }, serve: () => {} };

// "today" = a real day relative to the clock, so the agent's own Date.now() agrees with the test data
const ist = (off) => new Date(Date.now() + 330 * 60000 + off * 86400000).toISOString().slice(0, 10);
const TODAY = ist(0), TOMORROW = ist(1);
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const START = ist(-9);                         // project day 1 = nine days ago, so today = day 10
const dayOf = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(START + 'T00:00:00Z')) / 86400000) + 1;

let intent, google, sent;
const reset = (agentOn = true) => {
  globalThis.__tables = {
    whatsapp_messages: [{ id: 1, wa_id: '919687033999', direction: 'in', body: 'hi', status: 'received', ts: new Date().toISOString(), wa_message_id: 'wamid.me' }],
    agent_log: [], profiles: [],
    clients: [{ id: 'c1', name: 'Niraj Lesoles', data: { start: START } }, { id: 'c2', name: 'Kiran Toys', data: { start: START } }],
    settings: [{ key: 'db.contacts', data: { v: { c: { c1: { phone: '+91 98765 43210' }, c2: { phone: '+91 91111 22222' } } } } }, ...(agentOn ? [{ key: 'agent', data: { enabled: true } }] : [])],
    client_items: [{ client_id: 'c1', kind: 'meeting', key: 'M-1', data: { title: 'Weekly review', day: dayOf(TODAY) + 5, time: '11:00', status: 'Scheduled' } }],
    calendar_connections: [],
  };
  sent = [];
};
globalThis.fetch = async (url, init) => {
  url = String(url);
  if (url.includes('api.anthropic.com')) return new Response(JSON.stringify({ content: [{ text: JSON.stringify(intent) }] }));
  if (url.includes('oauth2.googleapis.com')) return new Response(JSON.stringify({ access_token: 'at' }));
  if (url.includes('freeBusy')) return google;
  if (url.includes('graph.facebook.com')) { const b = JSON.parse(init.body); sent.push(b); return new Response(JSON.stringify({ messages: [{ id: 'wamid.OUT' + sent.length }] })); }
  return new Response('{}');
};
const mod = await import('../../supabase/functions/whatsapp/index.ts');
const sign = (raw) => 'sha256=' + createHmac('sha256', 'appsecret').update(raw).digest('hex');
let seq = 0;
const incoming = (text, from = '919876543210', id = 'wamid.IN' + ++seq) => ({ entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: 'N' } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] });
const hook = (o) => { const raw = JSON.stringify(o); return mod.handler(new Request('https://x.supabase.co/functions/v1/whatsapp/webhook', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } })); };
const free = () => new Response(JSON.stringify({ calendars: { primary: { busy: [] } } }));
const meeting = () => __tables.client_items.find(r => r.key === 'M-1').data;
const toClient = () => sent.filter(b => b.to === '919876543210');
const toOwner = () => sent.filter(b => b.to === '919687033999');

let n = 0, failed = 0;
const t = async (name, fn) => { try { await fn(); n++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + (e && e.message)); } };

// pick a working day (not Sunday) for the proposed slot
let target = TOMORROW; if (dow(target) === 0) target = ist(2);
const origDay = dayOf(TODAY) + 5;

await t('off by default: nothing is sent and the meeting is untouched', async () => {
  reset(false); intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = free();
  assert.equal((await hook(incoming('can we do tomorrow?'))).status, 200);
  assert.equal(toClient().length, 0); assert.match(toOwner()[0].text.body, /New WhatsApp message/); assert.equal(meeting().day, origDay);
});
await t('free slot: replies to the client, moves the meeting, tells the owner', async () => {
  reset(); intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = free();
  await hook(incoming('this will not work for me, how about tomorrow?'));
  assert.equal(toClient().length, 1); assert.match(toClient()[0].text.body, /moved "Weekly review"/);
  assert.equal(meeting().day, dayOf(target)); assert.equal(meeting().time, '11:00');
  assert.equal(toOwner().length, 1); assert.match(toOwner()[0].text.body, /replied to Niraj Lesoles/);
  assert.equal(__tables.agent_log[0].action, 'replied');
});
await t('Meta re-delivering the same message does not reply twice', async () => {
  reset(); intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = free();
  const m = incoming('tomorrow?', '919876543210', 'wamid.DUP'); await hook(m); await hook(m);
  assert.equal(toClient().length, 1);
});
await t('clash with another client meeting: no reply to client, owner told with free options', async () => {
  reset(); intent = { intent: 'reschedule', date: target, time: '11:00', confidence: 0.95 }; google = free();
  __tables.client_items.push({ client_id: 'c2', kind: 'meeting', key: 'M-9', data: { title: 'Kiran call', day: dayOf(target), time: '11:00', status: 'Scheduled' } });
  await hook(incoming('tomorrow at 11?'));
  assert.equal(toClient().length, 0); assert.equal(meeting().day, origDay);
  assert.equal(toOwner().length, 1); assert.match(toOwner()[0].text.body, /did NOT reply/); assert.match(toOwner()[0].text.body, /Kiran/);
  assert.equal(__tables.agent_log[0].action, 'asked_owner');
});
await t('Google Calendar busy time blocks the slot', async () => {
  reset(); __tables.calendar_connections.push({ id: 'k1', kind: 'shared', refresh_token: 'rt' });
  intent = { intent: 'reschedule', date: target, time: '14:00', confidence: 0.95 };
  google = new Response(JSON.stringify({ calendars: { primary: { busy: [{ start: new Date(istToMs(target, '13:30')).toISOString(), end: new Date(istToMs(target, '15:00')).toISOString() }] } } }));
  await hook(incoming('how about 2pm tomorrow')); assert.equal(toClient().length, 0); assert.match(toOwner()[0].text.body, /Google Calendar/);
});
await t('Google connected but scope missing: not checked, so the owner decides', async () => {
  reset(); __tables.calendar_connections.push({ id: 'k1', kind: 'shared', refresh_token: 'rt' });
  intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = new Response(JSON.stringify({ error: { code: 403 } }), { status: 403 });
  await hook(incoming('tomorrow?')); assert.equal(toClient().length, 0); assert.match(toOwner()[0].text.body, /Could not read/);
});
await t('Google free: reply goes out and says both calendars were checked', async () => {
  reset(); __tables.calendar_connections.push({ id: 'k1', kind: 'shared', refresh_token: 'rt' });
  intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = free();
  await hook(incoming('tomorrow?')); assert.equal(toClient().length, 1); assert.match(toOwner()[0].text.body, /Google Calendar/);
});
await t('cancel / unclear messages are never answered by the agent', async () => {
  reset(); google = free();
  for (const i of [{ intent: 'cancel', date: null, time: null, confidence: 0.99 }, { intent: 'other', date: null, time: null, confidence: 0.2 }]) { intent = i; await hook(incoming('whatever')); }
  assert.equal(toClient().length, 0); assert.equal(toOwner().length, 2);
});
await t('unknown numbers and the owner themself are ignored', async () => {
  reset(); intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = free();
  await hook(incoming('tomorrow?', '919000000001')); await hook(incoming('tomorrow?', '919687033999'));
  assert.equal(toClient().length, 0); assert.equal(__tables.agent_log.length, 0);
});
await t('model returns garbage: owner decides', async () => {
  reset(); intent = 'not an object'; google = free();
  await hook(incoming('tomorrow?')); assert.equal(toClient().length, 0); assert.equal(toOwner().length, 1);
});
await t('after 24h of owner silence the owner note goes as an approved template', async () => {
  reset(); __tables.whatsapp_messages = []; intent = { intent: 'reschedule', date: target, time: null, confidence: 0.95 }; google = free();
  await hook(incoming('tomorrow?'));
  const o = toOwner(); assert.equal(o.length, 1); assert.equal(o[0].type, 'template'); assert.equal(o[0].template.name, 'goxl_agent_replied');
  assert.equal(o[0].template.components[0].parameters.length, 2);
});
console.log(`\n${n} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
