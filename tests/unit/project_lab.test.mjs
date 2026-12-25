// node --experimental-strip-types --test tests/unit/project_lab.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, parseTasks } from '../../supabase/functions/project-lab/lib.ts';

test('reads JSON wrapped in prose and remaps dependencies after dropping untitled rows', () => {
  const out = 'Here: ```json\n{"tasks":[{"title":""},{"title":"A","who":"x"},{"title":"B","deps":[0,1,9]}]}\n```';
  const t = parseTasks(out);
  assert.deepEqual(t.map((x) => x.title), ['A', 'B']);
  assert.deepEqual(t[1].deps, [0]);
});
test('garbage gives no tasks, and more than 40 are cut', () => {
  assert.deepEqual(parseTasks('sorry'), []);
  assert.equal(parseTasks(JSON.stringify({ tasks: Array.from({ length: 50 }, (_, i) => ({ title: 't' + i })) })).length, 40);
});
test('prompt names only the given people', () => {
  assert.match(buildPrompt([{ name: 'Asha', skills: 'AWS', open_tasks: 2 }], 'Bot', 'do it', '2026-12-25'), /"name":"Asha".*[\s\S]*Project: Bot/);
});
