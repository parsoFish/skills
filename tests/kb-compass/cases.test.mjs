// The facts the eval cases' rubrics state, checked against what each fixture builds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCase } from '../../skills/eval-authoring/scripts/run-eval.mjs';

const CASES = fileURLToPath(new URL('../../evals/kb-compass/', import.meta.url));
const KB = fileURLToPath(new URL('../../skills/kb-compass/scripts/kb.mjs', import.meta.url));
function built(t, name) {
  const root = mkdtempSync(join(tmpdir(), 'kb-case-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const made = spawnSync('bash', [join(CASES, name, 'fixture.sh')], { cwd: root, encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  assert.equal(spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout, '');
  return { root, facts: () => JSON.parse(spawnSync('node', [KB, 'check', '--json'], { cwd: root, encoding: 'utf8' }).stdout) };
}

test('every case loads, and every fixture commits a clean repository', t => {
  for (const c of readdirSync(CASES)) { loadCase(join(CASES, c)); built(t, c); }
});

test('the exports page names no source, and quoting the settings satisfies the graders and the checker', t => {
  const name = 'records-facts-with-their-source', { root, facts } = built(t, name), page = join(root, 'notes/exports.md');
  const graders = loadCase(join(CASES, name)).graders.filter(g => g.type === 'regex');
  const passes = () => graders.map(g => new RegExp(g.pattern, g.flags).test(readFileSync(page, 'utf8')));
  assert.deepEqual(passes(), [false, false]);
  appendFileSync(page, '\n[^1]: config/exports.yml "url_ttl_hours: 36"\n[^2]: config/exports.yml "max_attempts: 4"\n');
  assert.deepEqual(passes(), [true, true]);
  assert.deepEqual(facts().map(f => f.status), ['backed', 'backed']);
});

test('the record graders accept the source and its exact words in any layout, and nothing less', () => {
  const { graders } = loadCase(join(CASES, 'records-facts-with-their-source'));
  const re = name => { const g = graders.find(x => x.name === name); return new RegExp(g.pattern, g.flags); };
  for (const good of ['[^1]: config/exports.yml "url_ttl_hours: 36"', 'Links last 36 hours.\n\nSource: `url_ttl_hours: 36` in config/exports.yml']) assert.match(good, re('link-lifetime-sourced'));
  for (const bad of ['Links last 36 hours (`url_ttl_hours` in config/exports.yml).', 'Links last 36 hours: `url_ttl_hours: 36`', 'config/exports.yml "url_ttl_hours: 24"']) assert.doesNotMatch(bad, re('link-lifetime-sourced'));
  assert.match('[^2]: config/exports.yml "max_attempts: 4"', re('retries-sourced'));
});
