// attest.mjs against scratch git repositories: content keys, the pass rule, every verify reason.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, primary, entryId, skills, cases, snapshot, caseKey, readEvidence, writeEvidence, verdict, verifyEvidence, releaseReasons, strictest, verify } from '../scripts/attest.mjs';

const CONFIG = { threshold: 0.8, minDelta: 0.25, maxCostUsd: 3, jobs: 2, judgeModel: 'judge', matrix: [{ agent: 'a', model: 'm1', primary: true }, { agent: 'a', model: 'm2' }] };
const ID = 'a/m1';
/** A record as the runner writes it for the scratch case: its numbers follow from its grader rows. */
const rec = (score, without) => ({ score, without, delta: Math.round((score - without) * 1e4) / 1e4, fired: true, nearMiss: false, errors: [], graders: [{ name: 'fired', type: 'fired', with: 1, without: null }, { name: 'stamped', type: 'regex', with: score, without }] });
const PASS = rec(1, 0);
const OUT = { score: 1, without: null, delta: null, fired: false, nearMiss: true, errors: [], graders: [{ name: 'out', type: 'not_fired', with: 1, without: null }] };
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));

/** A scratch repo: one skill (demo) with a positive and a near-miss case, committed and tagged `base`. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'attest-'));
  made.push(root);
  const git = (...args) => { const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
  const write = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
  write('gate.config.json', JSON.stringify(CONFIG));
  write('package.json', '{ "version": "0.1.0" }');
  write('CHANGELOG.md', '# Changelog\n\n## Unreleased\n\n## 0.1.0\n- first\n');
  write('skills/demo/SKILL.md', '---\nname: demo\ndescription: Stamps. Use when stamping.\n---\n# Demo\n\nStamps a file.\n');
  write('skills/eval-authoring/scripts/run-eval.mjs', '// runner\n');
  write('skills/eval-authoring/scripts/run-eval.test.mjs', '// runner test\n');
  write('evals/demo/does-it/prompt.md', 'Stamp the project.\n');
  write('evals/demo/does-it/graders/fired.md', '---\ntype: fired\n---\nfired\n');
  write('evals/demo/does-it/graders/stamped.md', '---\ntype: regex\npattern: "stamped"\n---\nthe stamp is there\n');
  write('evals/demo/stays-out/prompt.md', 'Paint the fence.\n');
  write('evals/demo/stays-out/graders/out.md', '---\ntype: not_fired\n---\nnot its job\n');
  git('add', '-A'); git('commit', '-qm', 'base'); git('tag', 'base');
  const attest = (id = ID, overrides = {}) => {
    const snap = snapshot(root);
    writeEvidence(root, 'demo', { ...readEvidence(root, 'demo'), [id]: {
      'does-it': { ...PASS, key: caseKey(snap, 'demo', 'does-it'), ...overrides['does-it'] },
      'stays-out': { ...OUT, key: caseKey(snap, 'demo', 'stays-out'), ...overrides['stays-out'] },
    } });
  };
  return { root, git, write, attest };
}

test('loadConfig refuses a missing key and anything but exactly one primary', () => {
  const { root, write } = repo();
  assert.deepEqual(entryId(primary(loadConfig(root))), ID);
  write('gate.config.json', JSON.stringify({ ...CONFIG, minDelta: undefined }));
  assert.throws(() => loadConfig(root), /missing: minDelta/);
  write('gate.config.json', JSON.stringify({ ...CONFIG, matrix: [{ agent: 'a', model: 'm1' }] }));
  assert.throws(() => loadConfig(root), /exactly one entry marked primary/);
  write('gate.config.json', JSON.stringify({ ...CONFIG, matrix: [{ agent: 'a', model: 'm1', primary: true }, { agent: 'a', model: 'm2', primary: true }] }));
  assert.throws(() => loadConfig(root), /exactly one entry marked primary/, 'two models cannot both decide a merge');
});

test('skills and cases are read from the tree; a folder without SKILL.md or prompt.md is neither', () => {
  const { root, write } = repo();
  write('evals/demo/notes/readme.txt', 'x');
  assert.deepEqual(skills(root), ['demo']);
  assert.deepEqual(cases(root, 'demo'), ['does-it', 'stays-out']);
});

test('a case key moves with the skill, the case and the runner — and with nothing else', () => {
  const { root, write, git } = repo();
  const key = () => caseKey(snapshot(root), 'demo', 'does-it');
  const k0 = key();
  write('evals/demo/stays-out/prompt.md', 'Paint the shed.\n');
  write('skills/eval-authoring/scripts/run-eval.test.mjs', '// another test\n');
  write('skills/other/SKILL.md', '---\nname: other\n---\n# Other\n');
  write('evals/attest/demo.json', '{}');
  write('README.md', 'x');
  assert.equal(key(), k0, 'another case, the runner test, another skill, evidence, the README');
  git('add', '-A'); git('commit', '-qm', 'more');
  assert.equal(key(), k0, 'committing changes nothing: the key is over content, not history');
  write('skills/demo/references/more.md', 'detail\n');
  const k1 = key();
  assert.notEqual(k1, k0, 'an untracked file in the skill');
  write('evals/demo/does-it/prompt.md', 'Stamp it.\n');
  const k2 = key();
  assert.notEqual(k2, k1, 'the case');
  write('skills/eval-authoring/scripts/run-eval.mjs', '// runner v2\n');
  assert.notEqual(key(), k2, 'the runner');
});

test('verdict: the pass rule for a scored case and for a near-miss', () => {
  const why = e => verdict({ ...PASS, ...e }, CONFIG).why;
  assert.deepEqual(verdict(PASS, CONFIG), { ok: true, why: '' });
  assert.match(why({ score: 0.7 }), /score 0\.7 < 0\.8/);
  assert.match(why({ without: 0.9, delta: 0.1 }), /delta 0\.1 < 0\.25/);
  assert.match(why({ fired: false }), /did not load/);
  assert.match(why({ errors: ['with#1: timed out after 900s'] }), /a run errored: with#1: timed out/);
  assert.equal(verdict({ ...PASS, nearMiss: true, delta: null, without: null, fired: false }, CONFIG).ok, true);
  assert.match(why({ nearMiss: true, score: 0.5, fired: false }), /must leave alone/);
  for (const broken of [{ score: NaN }, { delta: NaN }, { score: null }, { delta: undefined }, { fired: undefined }, { errors: undefined, score: undefined }]) {
    assert.equal(verdict({ ...PASS, ...broken }, CONFIG).ok, false, `a record without real numbers never passes: ${JSON.stringify(broken)}`);
  }
});

test('verifyEvidence names every way a tree is not attested', () => {
  const { root, write, attest } = repo();
  assert.deepEqual(verifyEvidence(root, CONFIG), ['no evidence: demo/does-it', 'no evidence: demo/stays-out']);
  attest();
  assert.deepEqual(verifyEvidence(root, CONFIG), []);
  assert.deepEqual(verifyEvidence(root, CONFIG, 'a/m2'), ['no evidence: demo/does-it', 'no evidence: demo/stays-out'], 'another model has its own evidence');
  attest(ID, { 'does-it': rec(1, 0.9), 'stays-out': { score: 0, graders: [{ ...OUT.graders[0], with: 0 }] } });
  assert.deepEqual(verifyEvidence(root, CONFIG), ['case failed: demo/does-it — delta 0.1 < 0.25', 'case failed: demo/stays-out — near-miss score 0 < 1: the skill loaded on a request it must leave alone, or the request was not served']);
  attest();
  write('skills/demo/SKILL.md', '---\nname: demo\ndescription: Edited after the gate ran.\n---\n# Demo\n');
  assert.deepEqual(verifyEvidence(root, CONFIG), ['stale evidence: demo/does-it', 'stale evidence: demo/stays-out']);
  write('skills/bare/SKILL.md', '---\nname: bare\n---\n# Bare\n');
  assert.ok(verifyEvidence(root, CONFIG).includes('no cases: bare'));
});

test('verifyEvidence: a record must agree with its case and with its own grader rows', () => {
  const { root, write, attest } = repo();
  const why = overrides => { attest(ID, overrides); return verifyEvidence(root, CONFIG).join('\n'); };
  assert.equal(why({}), '');
  assert.match(why({ 'does-it': { ...rec(1, 1), fired: false, nearMiss: true } }), /evidence does not match its case: demo\/does-it — recorded as a near-miss/, 'one flipped word must not pass a case that proved nothing');
  assert.match(why({ 'stays-out': { ...OUT, nearMiss: false } }), /demo\/stays-out — recorded as an outcome case/);
  assert.match(why({ 'does-it': { ...PASS, graders: [] } }), /demo\/does-it — its grader rows are not the case's graders/);
  assert.match(why({ 'does-it': { ...rec(0.2, 0), score: 1, delta: 1 } }), /demo\/does-it — score 1 is not what its grader rows add up to \(0\.2\)/);
  assert.match(why({ 'does-it': { ...rec(1, 0.9), without: 0, delta: 1 } }), /demo\/does-it — without 0 is not what its grader rows add up to \(0\.9\)/);
  assert.match(why({ 'does-it': { ...PASS, delta: 0.5 } }), /demo\/does-it — delta 0\.5 is not score minus without/);
  attest();
  write('evals/demo/does-it/graders/stamped.md', '---\ntype: regexp\n---\n');
  assert.match(verifyEvidence(root, CONFIG).join('\n'), /case cannot be read: demo\/does-it — .*unsupported grader type/);
});

test('evidence files are written sorted, so two runs in a different order produce the same bytes', () => {
  const { root } = repo();
  writeEvidence(root, 'demo', { 'b/m': { z: { key: '1' }, a: { key: '2' } }, 'a/m': { c: { key: '3' } } });
  assert.deepEqual(Object.keys(readEvidence(root, 'demo')), ['a/m', 'b/m']);
  assert.deepEqual(Object.keys(readEvidence(root, 'demo')['b/m']), ['a', 'z']);
  assert.deepEqual(readEvidence(root, 'nothing-recorded'), {});
});

test('releaseReasons: a skill change needs a version bump and a changelog line, committed or not', () => {
  const { root, write, git } = repo();
  assert.deepEqual(releaseReasons(root, 'base'), [], 'nothing under skills/ changed');
  write('skills/demo/SKILL.md', '---\nname: demo\ndescription: Changed.\n---\n# Demo\n');
  assert.deepEqual(releaseReasons(root, 'base'), ['version not bumped', 'changelog not updated']);
  write('package.json', '{ "version": "0.1.1" }');
  assert.deepEqual(releaseReasons(root, 'base'), ['changelog not updated']);
  write('CHANGELOG.md', '# Changelog\n\n## Unreleased\n\n## 0.1.1 — 2026-12-31\n\n## 0.1.0\n- first\n');
  assert.deepEqual(releaseReasons(root, 'base'), ['changelog not updated'], 'a new heading with nothing under it says nothing');
  write('CHANGELOG.md', '# Changelog\n\n## Unreleased\n- fix(demo): changed\n\n## 0.1.0\n- first\n');
  assert.deepEqual(releaseReasons(root, 'base'), []);
  git('add', '-A'); git('commit', '-qm', 'change');
  assert.deepEqual(releaseReasons(root, 'base'), []);
  write('skills/fresh/SKILL.md', '---\nname: fresh\n---\n# Fresh\n');
  git('tag', 'base2');
  assert.deepEqual(releaseReasons(root, 'base2'), ['version not bumped', 'changelog not updated'], 'an untracked new skill counts');
  assert.deepEqual(releaseReasons(root, 'no-such-ref'), [], 'no base to compare against: nothing to say');
});

test('strictest: the change being judged cannot relax the pass rule or move the primary model', () => {
  const { root, write, git, attest } = repo();
  assert.deepEqual(strictest(root, CONFIG, 'base'), CONFIG, 'an unchanged config is itself');
  const lax = { ...CONFIG, threshold: 0, minDelta: 0, matrix: [{ agent: 'a', model: 'm1' }, { agent: 'a', model: 'm2', primary: true }] };
  write('gate.config.json', JSON.stringify(lax));
  const applied = strictest(root, loadConfig(root), 'base');
  assert.deepEqual([applied.threshold, applied.minDelta, entryId(primary(applied))], [0.8, 0.25, ID], 'the base commit\'s thresholds and primary still apply');
  attest(ID, { 'does-it': rec(1, 1) });
  assert.deepEqual(verify(root, { base: 'base' }).reasons, ['case failed: demo/does-it — delta 0 < 0.25'], 'zero-delta evidence stays red however the config is edited beside it');
  write('gate.config.json', JSON.stringify({ ...CONFIG, threshold: 0.9, minDelta: 0.5 }));
  assert.deepEqual([strictest(root, loadConfig(root), 'base').threshold, strictest(root, loadConfig(root), 'base').minDelta], [0.9, 0.5], 'tightening applies at once');
  git('add', '-A'); git('commit', '-qm', 'config'); git('tag', 'tight');
  assert.equal(strictest(root, loadConfig(root), 'tight').threshold, 0.9, 'once merged, the new config is the base');
  write('gate.config.json', JSON.stringify(CONFIG));
  git('rm', '-q', '--cached', 'gate.config.json'); git('commit', '-qm', 'no config at the base'); git('tag', 'bare');
  assert.deepEqual(strictest(root, CONFIG, 'bare'), CONFIG, 'a base without a config has nothing to hold on to');
  assert.deepEqual(strictest(root, CONFIG, 'no-such-ref'), CONFIG);
});

test('the CLI exits 1 on a tree that is not attested and 0 on one that is: CI reads nothing else', () => {
  const { root, attest } = repo();
  for (const rel of ['scripts/attest.mjs', 'skills/eval-authoring/scripts/run-eval.mjs', 'skills/eval-authoring/scripts/adapters.mjs']) cpSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), join(root, rel));
  const cli = () => spawnSync(process.execPath, [join(root, 'scripts/attest.mjs'), 'verify', '--base', 'base'], { encoding: 'utf8' });
  const red = cli();
  assert.equal(red.status, 1);
  assert.match(red.stdout, /^attest: NOT verified \(\d+ reasons\)/);
  attest();
  // the copied runner is new content under skills/: the release reasons apply, the evidence ones do not
  assert.deepEqual(cli().stderr.trim().split('\n'), ['attest: version not bumped', 'attest: changelog not updated']);
  spawnSync('git', ['add', '-A'], { cwd: root }); spawnSync('git', ['commit', '-qm', 'runner'], { cwd: root }); spawnSync('git', ['tag', '-f', 'base'], { cwd: root });
  attest();
  const green = cli();
  assert.deepEqual([green.status, green.stdout.trim()], [0, 'attest: verified']);
});

test('verify joins both checks; the CLI rejects anything but `verify`', () => {
  const { root, write, attest } = repo();
  attest();
  assert.deepEqual(verify(root, { base: 'base' }), { ok: true, reasons: [] });
  write('skills/demo/extra.md', 'x\n');
  assert.deepEqual(verify(root, { base: 'base' }).reasons, ['stale evidence: demo/does-it', 'stale evidence: demo/stays-out', 'version not bumped', 'changelog not updated']);
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/attest.mjs', import.meta.url)), 'digest'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /usage: node scripts\/attest\.mjs verify/);
});
