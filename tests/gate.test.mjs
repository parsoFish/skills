// gate.mjs against a scratch git repository with a fake runner: no model, no network, no spend.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { parseArgs, deterministic, plan, toEvidence, caseLine, measure, prune, ledgerLine, appendLedger, LEDGER_HEADER, main } from '../scripts/gate.mjs';
import { readEvidence, writeEvidence, verifyEvidence } from '../scripts/attest.mjs';

const CONFIG = { threshold: 0.8, minDelta: 0.25, maxCostUsd: 3, jobs: 2, judgeModel: 'judge', matrix: [{ agent: 'a', model: 'm1', primary: true }, { agent: 'a', model: 'm2' }] };
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'gate-'));
  made.push(root);
  const git = (...args) => { const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
  const write = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
  write('gate.config.json', JSON.stringify(CONFIG));
  write('package.json', '{ "version": "0.1.0" }');
  write('CHANGELOG.md', '# Changelog\n\n## Unreleased\n');
  write('README.md', '# Skills\n');
  for (const s of ['demo', 'other']) {
    write(`skills/${s}/SKILL.md`, `---\nname: ${s}\ndescription: Does ${s}. Use when asked.\n---\n# ${s}\n\nDoes ${s}.\n`);
    write(`evals/${s}/does-it/prompt.md`, `Do ${s}.\n`);
    write(`evals/${s}/does-it/graders/fired.md`, '---\ntype: tool_used\ntool: Skill\n---\nfired\n');
  }
  write('evals/demo/stays-out/prompt.md', 'Paint the fence.\n');
  write('evals/demo/stays-out/graders/out.md', '---\ntype: not_fired\n---\nnot its job\n');
  git('add', '-A'); git('commit', '-qm', 'base'); git('tag', 'base');
  return { root, git, write };
}

/** A runner stand-in: every case passes unless `fail` names it; records what it was asked to run. */
function fakeRun({ fail = [], calls = [], delayMs = 0 } = {}) {
  let active = 0;
  const run = async (caseDir, opts) => {
    const name = caseDir.split('/').slice(-2).join('/');
    calls.push({ name, ...opts, concurrent: ++active });
    await new Promise(r => setTimeout(r, delayMs));
    active--;
    if (fail.includes('throw:' + name)) throw new Error('fixture.sh failed (exit 3)');
    const nearMiss = name.endsWith('stays-out'), bad = fail.includes(name);
    return {
      judgeModel: opts.judgeModel, runs: 1, nearMiss, score: bad ? 0 : 1, without: nearMiss ? null : 0, delta: nearMiss ? null : bad ? 0 : 1,
      fired: !nearMiss && !bad, others: [], errors: [], costUsd: 0.25, durationMs: 60000, graders: [{ name: 'g', type: 'regex', with: 1, without: 0, detail: 'x'.repeat(500) }],
    };
  };
  return { run, calls };
}
const okSh = (cmd, argv) => ({ status: 0, out: cmd === 'git' ? 'abc1234\n' : argv.includes('--version') ? '9.8.7 (Agent)\n' : '' });
const gate = async (root, argv, extra = {}) => { const lines = []; const code = await main(argv, { root, sh: okSh, env: {}, log: l => lines.push(l), ...extra }); return { code, lines, last: lines.at(-1) }; };

test('parseArgs reads every flag the usage line names', () => {
  assert.deepEqual(parseArgs(['--skill', 's', '--case', 'c', '--model', 'm', '--agent', 'a', '--base', 'b', '--force', '--no-agentic', '--verify-only']),
    { skill: 's', case: 'c', model: 'm', agent: 'a', base: 'b', force: true, noAgentic: true, verifyOnly: true });
  assert.deepEqual(parseArgs([]), { skill: undefined, case: undefined, model: undefined, agent: undefined, base: undefined, force: false, noAgentic: false, verifyOnly: false });
});

test('deterministic runs lint and tests, adds weight only when the script exists, and keeps the failing output', () => {
  const { root, write } = repo();
  const seen = [];
  const sh = (cmd, argv) => { seen.push([cmd, ...argv].join(' ')); return { status: argv[0] === 'test' ? 1 : 0, out: 'not ok 3 - something\n# fail 1\n' }; };
  const steps = deterministic(root, sh);
  assert.deepEqual(steps.map(s => [s.name, s.ok]), [['lint', true], ['tests', false]]);
  assert.match(steps[1].detail, /not ok 3 - something/);
  write('scripts/weight.mjs', '');
  assert.deepEqual(deterministic(root, sh).map(s => s.name), ['lint', 'tests', 'weight']);
  assert.ok(seen.includes('node scripts/weight.mjs') && seen.includes('node scripts/lint-skills.mjs') && seen.includes('npm test --silent'));
});

test('plan measures what has no current passing evidence and reuses the rest', async () => {
  const { root, write } = repo();
  const names = (items, action) => items.filter(i => i.action === action).map(i => `${i.skill}/${i.case}`);
  assert.deepEqual(names(plan(root, CONFIG, 'a/m1'), 'measure'), ['demo/does-it', 'demo/stays-out', 'other/does-it']);
  await measure(root, CONFIG, CONFIG.matrix[0], plan(root, CONFIG, 'a/m1'), { run: fakeRun({ fail: ['other/does-it'] }).run, log: () => {} });
  assert.deepEqual(names(plan(root, CONFIG, 'a/m1'), 'measure'), ['other/does-it'], 'a failing result is never reused');
  assert.deepEqual(names(plan(root, CONFIG, 'a/m1'), 'reuse'), ['demo/does-it', 'demo/stays-out']);
  assert.deepEqual(names(plan(root, CONFIG, 'a/m2'), 'measure').length, 3, 'another model starts with nothing');
  assert.deepEqual(names(plan(root, CONFIG, 'a/m1', { force: true }), 'measure').length, 3);
  assert.deepEqual(names(plan(root, CONFIG, 'a/m1', { skill: 'demo', case: 'stays-out', force: true }), 'measure'), ['demo/stays-out']);
  write('skills/demo/SKILL.md', '---\nname: demo\ndescription: Edited.\n---\n# demo\n\nEdited.\n');
  assert.deepEqual(names(plan(root, CONFIG, 'a/m1'), 'measure'), ['demo/does-it', 'demo/stays-out', 'other/does-it'], 'editing a skill re-measures its cases only');
});

test('measure hands the runner the skill, the whole collection and the matrix entry; evidence is small and per model', async () => {
  const { root } = repo();
  const { run, calls } = fakeRun({ delayMs: 20 });
  const lines = [];
  await measure(root, CONFIG, CONFIG.matrix[0], plan(root, CONFIG, 'a/m1'), { run, cli: '9.8.7', log: l => lines.push(l), now: new Date('2026-12-31T10:00:00Z') });
  const call = calls.find(c => c.name === 'demo/does-it');
  assert.deepEqual([call.skill, call.collection, call.agent, call.model, call.judgeModel, call.maxCostUsd], [join(root, 'skills/demo'), join(root, 'skills'), 'a', 'm1', 'judge', 3]);
  assert.deepEqual(call.hide, [join(root, 'evals')], 'the other cases are look-alike answers: the agent must not see them');
  assert.equal(Math.max(...calls.map(c => c.concurrent)), 2, 'config.jobs cases at a time');
  const e = readEvidence(root, 'demo')['a/m1']['does-it'];
  assert.deepEqual([e.at, e.cli, e.score, e.delta, e.fired, e.costUsd], ['2026-12-31', '9.8.7', 1, 1, true, 0.25]);
  assert.equal(e.graders[0].detail.length, 240);
  assert.ok(readFileSync(join(root, 'evals/attest/demo.json')).length < 1500, 'two cases of evidence stay under 1.5 kB');
  assert.match(lines.find(l => l.includes('demo/does-it')), /^ok {4}demo\/does-it {2}score 1 {2}without 0 {2}Δ \+1 {2}\$0\.25 {2}1\.0 min$/);
  await measure(root, CONFIG, CONFIG.matrix[1], plan(root, CONFIG, 'a/m2'), { run: fakeRun({ fail: ['demo/does-it'] }).run, log: l => lines.push(l) });
  assert.deepEqual(Object.keys(readEvidence(root, 'demo')), ['a/m1', 'a/m2']);
  assert.equal(readEvidence(root, 'demo')['a/m1']['does-it'].score, 1, 'the other model run left the primary evidence alone');
  assert.match(lines.at(-1) + lines.at(-2) + lines.at(-3), /FAIL  demo\/does-it .* — score 0 < 0\.8/);
});

test('a setup failure is recorded as a failing case, not thrown away', async () => {
  const { root } = repo();
  const done = await measure(root, CONFIG, CONFIG.matrix[0], plan(root, CONFIG, 'a/m1', { skill: 'other' }), { run: fakeRun({ fail: ['throw:other/does-it'] }).run, log: () => {} });
  assert.deepEqual(done[0].evidence.errors, ['setup: fixture.sh failed (exit 3)']);
  assert.deepEqual(verifyEvidence(root, CONFIG).filter(r => r.includes('other')), ['case failed: other/does-it — a run errored: setup: fixture.sh failed (exit 3)']);
});

test('prune drops evidence of deleted cases; toEvidence, caseLine and the ledger format', () => {
  const { root } = repo();
  writeEvidence(root, 'demo', { 'a/m1': { 'does-it': { key: 'k' }, gone: { key: 'k' } }, 'a/m2': { gone: { key: 'k' } } });
  prune(root);
  assert.deepEqual(readEvidence(root, 'demo'), { 'a/m1': { 'does-it': { key: 'k' } }, 'a/m2': {} });
  const e = toEvidence({ judgeModel: 'j', runs: 2, nearMiss: true, score: 1, without: null, delta: null, fired: false, others: ['x'], errors: [], costUsd: 0.1, durationMs: 30000, graders: [], kept: '/tmp/x', case: 'c', skill: 's', agent: 'a', model: 'm' }, 'KEY', '1.2.3', '2026-12-31');
  assert.deepEqual(Object.keys(e), ['key', 'at', 'cli', 'judgeModel', 'runs', 'nearMiss', 'score', 'without', 'delta', 'fired', 'others', 'errors', 'costUsd', 'durationMs', 'graders']);
  assert.equal(caseLine({ skill: 's', case: 'c' }, e, CONFIG, true), 'reuse s/c  stayed out yes  $0.10  0.5 min  (measured 2026-12-31)');
  const row = { date: '2026-12-31', commit: 'abc1234', skills: 'demo', cases: '2 cases', costUsd: 0.5, durationMs: 120000, models: 'a/m1 judge j', verdict: 'PASS' };
  assert.equal(ledgerLine(row), '| 2026-12-31 | abc1234 | demo | 2 cases | $0.50 | 2.0 min | a/m1 judge j | PASS |');
  appendLedger(root, row); appendLedger(root, row);
  assert.equal(readFileSync(join(root, 'evals/ledger.md'), 'utf8'), LEDGER_HEADER + (ledgerLine(row) + '\n').repeat(2));
});

test('the whole gate: one command measures, attests, reports — and a second run costs nothing', async () => {
  const { root, write } = repo();
  write('README.md', '# Skills\n\n<!-- skills-catalog:start -->\nold\n<!-- skills-catalog:end -->\n');
  const first = await gate(root, [], fakeRun());
  assert.equal(first.code, 0);
  assert.match(first.last, /^gate: PASS \(attested on a\/m1: 3 measured, 0 reused, \$0\.75, /);
  assert.ok(first.lines.includes('gate: a/m1 — 3 case(s) to measure, 0 reused (up to $3 per agent run, 2 at a time)'));
  assert.match(readFileSync(join(root, 'evals/REPORT.md'), 'utf8'), /# Evidence report — ATTESTED on a\/m1/);
  assert.match(readFileSync(join(root, 'README.md'), 'utf8'), /\[demo\]\(skills\/demo\/SKILL\.md\)/);
  assert.match(readFileSync(join(root, 'evals/ledger.md'), 'utf8'), /\| abc1234 \| demo\+other \| 3 cases \| \$0\.75 \| .* \| a\/m1 judge judge \| PASS \|/);
  assert.ok(first.lines.some(l => l.startsWith('note: before the pull request — version not bumped')) === false, 'skills/ is unchanged against the default base here');

  const second = fakeRun();
  const again = await gate(root, [], second);
  assert.equal(second.calls.length, 0);
  assert.match(again.last, /^gate: PASS \(attested on a\/m1: 0 measured, 3 reused, \$0\.00, /);
  assert.equal((await gate(root, ['--verify-only', '--base', 'base'])).last, 'gate: PASS (attested on a/m1)');

  write('skills/other/SKILL.md', '---\nname: other\ndescription: Does other, edited. Use when asked.\n---\n# other\n\nDoes other.\n');
  const stale = await gate(root, ['--verify-only', '--base', 'base']);
  assert.equal(stale.code, 1);
  assert.deepEqual(stale.lines.filter(l => l.startsWith('FAIL')), ['FAIL  stale evidence: other/does-it', 'FAIL  version not bumped', 'FAIL  changelog not updated']);
  const third = fakeRun();
  const edited = await gate(root, ['--base', 'base'], third);
  assert.deepEqual(third.calls.map(c => c.name), ['other/does-it'], 'only the edited skill is paid for');
  assert.ok(edited.lines.some(l => l.startsWith('note: before the pull request — version not bumped')));
  assert.equal(edited.code, 0);
});

test('a failing case fails the gate; another model is recorded without deciding anything', async () => {
  const { root } = repo();
  const failed = await gate(root, [], fakeRun({ fail: ['demo/stays-out'] }));
  assert.equal(failed.code, 1);
  assert.ok(failed.lines.includes('FAIL  case failed: demo/stays-out — near-miss score 0 < 1: the skill loaded on a request it must leave alone, or the request was not served'));
  assert.match(failed.last, /^gate: FAIL — 1 reason\(s\), see docs\/gate-runbook\.md \(3 measured/);
  assert.match(readFileSync(join(root, 'evals/ledger.md'), 'utf8'), /\| a\/m1 judge judge \| NOT ATTESTED: 1 reason\(s\), 2\/3 pass \|/);
  const other = await gate(root, ['--model', 'm2'], fakeRun({ fail: ['demo/does-it'] }));
  assert.equal(other.code, 0);
  assert.match(other.last, /^gate: RECORDED a\/m2 — 2\/3 case\(s\) pass \(3 measured, 0 reused, \$0\.75, .*\); the merge gate is a\/m1$/);
  assert.match(readFileSync(join(root, 'evals/ledger.md'), 'utf8'), /\| a\/m2 judge judge \| RECORDED 2\/3 pass \|/);
});

test('the paths that spend nothing: a failing check, --no-agentic, --verify-only on a bare tree, a recorded bypass', async () => {
  const { root } = repo();
  const { run, calls } = fakeRun();
  const sh = (cmd, argv) => (argv[0] === 'scripts/lint-skills.mjs' ? { status: 1, out: 'skills/demo/SKILL.md:1: [frontmatter-spec] name missing\n' } : okSh(cmd, argv));
  const lint = await gate(root, [], { run, sh });
  assert.deepEqual([lint.code, lint.last], [1, 'gate: FAIL lint']);
  assert.ok(lint.lines[0].includes('[frontmatter-spec] name missing'));
  assert.deepEqual([(await gate(root, ['--no-agentic'], { run })).last], ['gate: DETERMINISTIC ONLY — not a merge gate']);
  const bare = await gate(root, ['--verify-only'], { run });
  assert.equal(bare.code, 1);
  assert.match(bare.last, /^gate: FAIL attest verify — 3 reason\(s\)/);
  const bypass = await gate(root, ['--verify-only'], { run, env: { SKILLS_GATE_BYPASS_REASON: 'runner down | see issue' } });
  assert.deepEqual([bypass.code, bypass.last], [0, 'gate: DETERMINISTIC ONLY — bypass recorded in evals/ledger.md: runner down   see issue']);
  assert.match(readFileSync(join(root, 'evals/ledger.md'), 'utf8'), /\| 0 cases \| \$0\.00 \| 0\.0 min \| a\/m1 judge judge \| BYPASS: runner down {3}see issue \|/);
  assert.equal(calls.length, 0);
  assert.equal(existsSync(join(root, 'evals/attest')), false);
});
