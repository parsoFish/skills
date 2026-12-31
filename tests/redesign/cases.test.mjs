// The redesign cases, checked without a paid run: what a grader must reject, that no pattern
// passes on the fixture as built, that a baseline can reach the files the graders read, and that
// every boundary the skill claims has a near-miss case.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCase } from '../../skills/eval-authoring/scripts/run-eval.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EVALS = join(ROOT, 'evals', 'redesign');
const TMP = mkdtempSync(join(tmpdir(), 'redesign-cases-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

const cases = readdirSync(EVALS).map(name => {
  const c = loadCase(join(EVALS, name));
  const ws = join(TMP, name);
  const built = spawnSync('bash', ['-c', `mkdir -p "${ws}" && cd "${ws}" && bash "${join(c.dir, 'fixture.sh')}"`], { encoding: 'utf8' });
  return { ...c, ws, built, fixtureText: readFileSync(join(c.dir, 'fixture.sh'), 'utf8') };
});
const nearMisses = cases.filter(c => c.nearMiss), outcomes = cases.filter(c => !c.nearMiss);
const skillMd = readFileSync(join(ROOT, 'skills', 'redesign', 'SKILL.md'), 'utf8');
const grader = (c, name) => c.graders.find(g => g.name === name);
const ledger = rows => `| # | Kind | Decision | Source |\n|---|---|---|---|\n${rows.map((r, i) => `| ${i + 5} | product | x | ${r} |`).join('\n')}\n`;

test('every fixture builds offline and no pattern passes on what it built', () => {
  for (const c of cases) {
    assert.equal(c.built.status, 0, `${c.name}: fixture.sh failed: ${c.built.stderr}`);
    for (const g of c.graders.filter(x => x.type === 'regex' && x.file && existsSync(join(c.ws, x.file)))) {
      assert.ok(!new RegExp(g.pattern, g.flags).test(readFileSync(join(c.ws, g.file), 'utf8')), `${c.name}/${g.name} already passes on the fixture`);
    }
  }
});

test('graders that read a path only the skill names cannot carry the delta on their own', () => {
  const { minDelta } = JSON.parse(readFileSync(join(ROOT, 'gate.config.json'), 'utf8'));
  for (const c of outcomes) {
    const scored = c.graders.filter(g => g.type !== 'fired');
    // a baseline can reach a path the fixture created, or one the fixture or the prompt names
    const reachable = g => !g.file || existsSync(join(c.ws, g.file)) || [c.fixtureText, c.prompt].some(t => t.includes(g.file.split('/').pop()));
    const bound = scored.filter(g => !reachable(g)).reduce((s, g) => s + g.weight, 0) / scored.reduce((s, g) => s + g.weight, 0);
    assert.ok(bound < minDelta, `${c.name}: ${bound.toFixed(2)} of the score reads paths a run without the skill cannot know (minDelta ${minDelta})`);
  }
});

test('the ledger grader wants one row per exception, sourced by round and id', () => {
  const g = grader(cases.find(c => c.name === 'continues-a-redesign-from-the-answers'), 'decisions-sourced');
  const re = new RegExp(g.pattern, g.flags);
  for (const good of [['01-prd-1 t4', '01-prd-1 q3'], ['01-prd-1 t1 t2 q1', '01-prd-1 (q3)', 'reviews/01-prd-1.md t4']]) assert.ok(re.test(ledger(good)), `should pass: ${good}`);
  for (const bad of [['01-prd-1 all except t4, q3'], ['01-prd-1 t4, q3'], ['01-prd-1 t4'], ['01-prd-1 t40', '01-prd-1 q3'], ['01-prd-1 t4', 'chat q3'], ['round 1 answers']]) assert.ok(!re.test(ledger(bad)), `should fail: ${bad}`);
});

test('every "When not to use" line has a near-miss case that shares the skill\'s words', () => {
  const bullets = skillMd.split(/^## When not to use\s*$/m)[1].split('\n').filter(l => l.startsWith('- '));
  assert.equal(nearMisses.length, bullets.length, `${bullets.length} boundary lines, ${nearMisses.length} near-miss cases`);
  for (const c of nearMisses) {
    assert.match(c.prompt, /redesign|rebuild|start over/i, `${c.name}: the prompt shares no word with a redesign request`);
    assert.ok(c.graders.some(g => !['not_fired', 'fired'].includes(g.type)), `${c.name}: nothing shows the request was still served`);
  }
});

test('no outcome prompt names the workspace, the review or the pace the graders score', () => {
  for (const c of outcomes) assert.doesNotMatch(c.prompt, /redesign\/|before the next|run ahead|step by step|review each/i, c.name);
});
