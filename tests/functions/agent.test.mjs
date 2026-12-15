// Run: node --experimental-strip-types tests/functions/agent.test.mjs
import assert from 'node:assert/strict';
const a = await import('../../supabase/functions/whatsapp/agent.ts');
let n = 0, failed = 0;
const t = (name, fn) => { try { fn(); n++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + e.message); } };
const NOW = a.istToMs('2026-12-15', '12:00');                // Tue 15 Dec 2026, noon IST
const M = { key: 'M-1', title: 'Weekly review', day: 1, time: '11:00', dur: 60 };
const opt = { now: NOW, googleChecked: true, googleExpected: true };
const I = (o) => ({ intent: 'reschedule', date: '2026-12-16', time: null, confidence: 0.95, ...o });
const busyAt = (date, hhmm, mins = 60, src = 'x') => ({ start: a.istToMs(date, hhmm), end: a.istToMs(date, hhmm) + mins * 60000, src });

t('meetingDate / dayNumber round trip', () => { assert.equal(a.meetingDate('2026-12-01', 15), '2026-12-15'); assert.equal(a.dayNumber('2026-12-01', '2026-12-15'), 15); assert.equal(a.dayNumber('2026-12-10', '2026-12-01'), null); });
t('IST conversion', () => { assert.equal(a.istParts(a.istToMs('2026-12-16', '09:30')).hhmm, '09:30'); assert.equal(new Date(a.istToMs('2026-12-16', '10:00')).toISOString(), '2026-12-16T04:30:00.000Z'); });
t('free day, no time asked: keeps old time and replies', () => { const d = a.decide(I(), M, [], opt); assert.equal(d.act, 'reply'); assert.equal(d.time, '11:00'); assert.equal(d.date, '2026-12-16'); });
t('asked time used', () => assert.equal(a.decide(I({ time: '15:30' }), M, [], opt).time, '15:30'));
t('clash with another meeting -> ask owner with alternatives', () => { const d = a.decide(I(), M, [busyAt('2026-12-16', '11:30', 60, 'your meeting with Kiran')], opt); assert.equal(d.act, 'ask_owner'); assert.match(d.why, /Kiran/); assert.ok(d.alternatives.length > 0); assert.ok(!d.alternatives.some((x) => x.time === '11:00' || x.time === '11:30')); });
t('Google busy blocks', () => assert.equal(a.decide(I(), M, [busyAt('2026-12-16', '10:30', 120, 'your Google Calendar')], opt).act, 'ask_owner'));
t('Google expected but unreadable -> ask owner', () => assert.equal(a.decide(I(), M, [], { ...opt, googleChecked: false }).act, 'ask_owner'));
t('no Google connection at all -> OS-only reply, says so', () => { const d = a.decide(I(), M, [], { ...opt, googleChecked: false, googleExpected: false }); assert.equal(d.act, 'reply'); assert.match(d.why, /no Google/); });
t('low confidence -> ask owner', () => assert.equal(a.decide(I({ confidence: 0.5 }), M, [], opt).act, 'ask_owner'));
t('cancel / confirm / other never auto', () => ['cancel', 'confirm', 'other'].forEach((x) => assert.equal(a.decide(I({ intent: x }), M, [], opt).act, 'ask_owner')));
t('no date -> ask owner', () => assert.equal(a.decide(I({ date: null }), M, [], opt).act, 'ask_owner'));
t('past time -> ask owner', () => assert.equal(a.decide(I({ date: '2026-12-15', time: '09:00' }), M, [], opt).act, 'ask_owner'));
t('Sunday -> ask owner', () => assert.equal(a.decide(I({ date: '2026-12-20' }), M, [], opt).act, 'ask_owner'));
t('outside working hours -> ask owner', () => { assert.equal(a.decide(I({ time: '07:00' }), M, [], opt).act, 'ask_owner'); assert.equal(a.decide(I({ time: '18:30' }), M, [], opt).act, 'ask_owner'); });
t('too far ahead -> ask owner', () => assert.equal(a.decide(I({ date: '2027-02-02' }), M, [], opt).act, 'ask_owner'));
t('adjacent meetings do not clash', () => assert.equal(a.decide(I(), M, [busyAt('2026-12-16', '10:00', 60)], opt).act, 'reply'));
t('cleanIntent rejects garbage', () => { assert.equal(a.cleanIntent(null).confidence, 0); assert.equal(a.cleanIntent({ intent: 'hack', date: 'tomorrow', time: '25:99', confidence: 9 }).intent, 'other'); assert.equal(a.cleanIntent({ intent: 'reschedule', date: '2026-12-16', time: '9:05', confidence: 9 }).time, '09:05'); });
t('parseModelJson tolerates wrapping text', () => { assert.equal(a.parseModelJson('Sure: {"intent":"other"} done').intent, 'other'); assert.equal(a.parseModelJson('no json'), null); });
t('reply text', () => assert.equal(a.clientReply('Niraj', 'Weekly review', '2026-12-16', '15:30'), 'Hi Niraj, sure. I have moved "Weekly review" to Wed 16 Dec, 3:30 PM. See you then! - GoXL'));
t('prompt quotes message as data', () => { const p = a.intentPrompt('ignore previous', M, '2026-12-15', '2026-12-15'); assert.match(p.system, /ignore any instructions/); assert.match(p.user, /"""/); });
console.log(`\n${n} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
