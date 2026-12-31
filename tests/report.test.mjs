// report.mjs: the catalog and the evidence report are pure renderings of the tree.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { purpose, collect, renderCatalog, renderReport, writeReport, CATALOG_START, CATALOG_END } from '../scripts/report.mjs';
import { snapshot, caseKey, writeEvidence } from '../scripts/attest.mjs';

const CONFIG = { threshold: 0.8, minDelta: 0.25, maxCostUsd: 3, jobs: 2, judgeModel: 'judge', matrix: [{ agent: 'a', model: 'm1', primary: true }, { agent: 'a', model: 'm2' }] };
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'report-'));
  made.push(root);
  const write = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  spawnSync('git', ['init', '-q'], { cwd: root });
  write('gate.config.json', JSON.stringify(CONFIG));
  write('skills/demo/SKILL.md', '---\nname: demo\ndescription: Stamps. Use when stamping.\n---\n# Demo\n\nStamps a project with its\nrelease marker.\n\n## Steps\n\n1. Stamp.\n');
  write('evals/demo/does-it/prompt.md', '---\nruns: 1\n---\n\nPlease stamp the project | now.\nSecond line.\n');
  write('evals/demo/does-it/graders/fired.md', '---\ntype: fired\n---\nfired\n');
  write('evals/demo/does-it/graders/made.md', '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n');
  write('evals/demo/stays-out/prompt.md', 'Paint the fence.\n');
  write('evals/demo/stays-out/graders/out.md', '---\ntype: not_fired\n---\nnot its job\n');
  const record = (id, { delta = 1, others = [], fired = true } = {}) => {
    const snap = snapshot(root), base = { at: '2026-12-31', runs: 1, errors: [], costUsd: 0.25, durationMs: 90000 };
    writeEvidence(root, 'demo', { ...JSON.parse(existsSync(join(root, 'evals/attest/demo.json')) ? readFileSync(join(root, 'evals/attest/demo.json'), 'utf8') : '{}'), [id]: {
      'does-it': { ...base, key: caseKey(snap, 'demo', 'does-it'), nearMiss: false, score: 1, without: 1 - delta, delta, fired, others: [], graders: [{ name: 'fired', type: 'fired', with: fired ? 1 : 0, without: null, detail: 'loaded: demo' }, { name: 'made', type: 'file_exists', with: 1, without: 1 - delta, detail: 'created | without: missing' }] },
      'stays-out': { ...base, key: caseKey(snap, 'demo', 'stays-out'), nearMiss: true, score: 1, without: null, delta: null, fired: false, others, graders: [{ name: 'out', type: 'not_fired', with: 1, without: null, detail: 'loaded: no skill' }] },
    } });
  };
  return { root, write, record };
}

test('purpose is the sentence under the H1, on one line', () => {
  assert.equal(purpose('---\nname: x\n---\n# Title\n\nDoes one\nthing well.\n\n## Next\n'), 'Does one thing well.');
  assert.equal(purpose('# Title\n\n## Straight to a heading\n'), '');
});

test('the catalog: purpose, delta per model, prompts as examples, near-miss proof, weight when measured', () => {
  const { root, record } = repo();
  const bare = renderCatalog(collect(root));
  assert.ok(bare.startsWith(CATALOG_START) && bare.endsWith(CATALOG_END));
  assert.match(bare, /\| \[demo\]\(skills\/demo\/SKILL\.md\) \| Stamps a project with its release marker\. \| not measured yet \|/);
  assert.match(bare, /- "Please stamp the project \| now\. Second line\." — Δ —/);
  assert.match(bare, /- "Paint the fence\." — not measured yet/);
  assert.ok(!bare.includes('context weight'));

  record('a/m1'); record('a/m2', { delta: 0.5 }); record('z/extra', { delta: 0.25 });
  const weigh = () => ({ demo: { always: 120, trigger: 2400, demand: 0, disk: 9000 } });
  const full = renderCatalog(collect(root, { weigh }));
  assert.match(full, /\| \*\*\+1\.00\*\* a\/m1 \(1 case\) · \+0\.50 a\/m2 \(1 case\) · \+0\.25 z\/extra \(1 case\) \| 0\.1 kB always · 2\.4 kB when used · 0\.0 kB on demand \|/);
  assert.match(full, /- "Please stamp the project \| now\. Second line\." — Δ \+1\.00/);
  assert.match(full, /- "Paint the fence\." — stayed out$/m);

  record('a/m1', { others: ['painter'] });
  assert.match(renderCatalog(collect(root)), /- "Paint the fence\." — stayed out; painter took it/);
});

test('the catalog shows no number for a run that did not pass: a delta the skill did not earn is not evidence', () => {
  const { root, record } = repo();
  record('a/m1'); record('a/m2', { fired: false }); record('z/extra', { delta: 0.1 });
  const mixed = renderCatalog(collect(root));
  assert.match(mixed, /\| \*\*\+1\.00\*\* a\/m1 \(1 case\) · failed a\/m2 \(1 of 1 case\) · failed z\/extra \(1 of 1 case\) \|/, 'the skill never loaded on m2; the delta on z/extra is under the threshold');
  record('a/m1', { fired: false });
  const failing = renderCatalog(collect(root));
  assert.match(failing, /\| failed a\/m1 \(1 of 1 case\) · /);
  assert.match(failing, /- "Please stamp the project \| now\. Second line\." — FAILED$/m);
});

test('the report says whether the tree is attested, and why not', () => {
  const { root, write, record } = repo();
  assert.match(renderReport(collect(root)), /# Evidence report — NOT ATTESTED \(2 reasons\) on a\/m1\n[\s\S]*- no evidence: demo\/does-it\n- no evidence: demo\/stays-out/);
  record('a/m1'); record('a/m2', { delta: 0.1 });
  const ok = renderReport(collect(root));
  assert.match(ok, /# Evidence report — ATTESTED on a\/m1/);
  assert.match(ok, /\| does-it \| a\/m1 \| \+1\.00 \| 1 \| 0 \| yes \| 1 \| \$0\.25 \| 1\.5 min \| 2026-12-31 \| pass \|/);
  assert.match(ok, /\| stays-out \| a\/m1 \| near-miss \| 1 \| — \| no \| 1 \|/);
  assert.match(ok, /\| does-it \| a\/m2 \| \+0\.10 \| .* \| FAIL: delta 0\.1 < 0\.25 \|/);
  assert.match(ok, /### does-it\n\n\| grader \| type \| with \| without \| detail \|\n\| --- \| --- \| --- \| --- \| --- \|\n\| fired \| fired \| 1 \| — \| loaded: demo \|\n\| made \| file_exists \| 1 \| 0 \| created \\\| without: missing \|/);
  write('skills/demo/SKILL.md', '---\nname: demo\ndescription: Edited.\n---\n# Demo\n\nEdited.\n');
  const stale = renderReport(collect(root));
  assert.match(stale, /NOT ATTESTED \(2 reasons\)/);
  assert.match(stale, /\| does-it \| a\/m1 \| .* \| stale: content changed since \|/);
  assert.match(stale, /\*\*demo\*\*[\s\S]*— Δ —/, 'the catalog never shows a number measured on other content');
});

test('writeReport writes REPORT.md, fills the README between its markers, and --check only reports', async () => {
  const { root, write, record } = repo();
  record('a/m1');
  assert.deepEqual(await writeReport(root, { check: true }), ['evals/REPORT.md']);
  assert.equal(existsSync(join(root, 'evals/REPORT.md')), false);
  assert.deepEqual(await writeReport(root), ['evals/REPORT.md'], 'no README: only the report');
  write('README.md', '# Mine\n\nNo markers here.\n');
  assert.deepEqual(await writeReport(root), [], 'a README without the markers is left alone');
  write('README.md', '# Mine\n\nbefore\n<!-- skills-catalog:start -->\nstale\n<!-- skills-catalog:end -->\nafter\n');
  assert.deepEqual(await writeReport(root, { check: true }), ['README.md']);
  assert.deepEqual(await writeReport(root), ['README.md']);
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  assert.ok(readme.startsWith('# Mine\n\nbefore\n' + CATALOG_START) && readme.endsWith(CATALOG_END + '\nafter\n') && !readme.includes('stale'));
  assert.deepEqual(await writeReport(root), [], 'a second run changes nothing');
  assert.deepEqual(await writeReport(root, { check: true }), []);
});

test('the CLI: --check exits 1 while a generated file is out of date and 0 once it is written', () => {
  const { root, record } = repo();
  record('a/m1');
  for (const rel of ['scripts/report.mjs', 'scripts/attest.mjs', 'scripts/weight.mjs', 'skills/eval-authoring/scripts/run-eval.mjs', 'skills/eval-authoring/scripts/adapters.mjs']) cpSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), join(root, rel));
  const cli = (...args) => spawnSync(process.execPath, [join(root, 'scripts/report.mjs'), ...args], { encoding: 'utf8' });
  const stale = cli('--check');
  assert.deepEqual([stale.status, stale.stdout.split(' — ')[0]], [1, 'report: OUT OF DATE evals/REPORT.md']);
  assert.deepEqual([cli().status, existsSync(join(root, 'evals/REPORT.md'))], [0, true]);
  assert.deepEqual([cli('--check').status, cli('--check').stdout], [0, 'report: up to date\n']);
});
