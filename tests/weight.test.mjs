import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { measure, judge, update, raise, history, malformed, dead, shippedTests, frontmatter } from '../scripts/weight.mjs';
import { variants, ablate } from '../scripts/ablate.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEIGHT = join(ROOT, 'scripts', 'weight.mjs');
const ABLATE = join(ROOT, 'scripts', 'ablate.mjs');
const SKILL_MD = '---\nname: demo\ndescription: "Does X. Use when Y."\n---\n\n# Demo\n\nIntro.\n\n## Steps\n\nRead [the guide](references/guide.md); run `scripts/run.mjs`.\n\n## Extras\n\nNothing.\n';
const DEMO = {
  'skills/demo/SKILL.md': SKILL_MD,
  'skills/demo/references/guide.md': 'g'.repeat(100),
  'skills/demo/scripts/run.mjs': "import './lib.mjs';\n",
  'skills/demo/scripts/lib.mjs': 'export const a = 1;\n',
  'tests/demo/lib.test.mjs': "import '../../skills/demo/scripts/lib.mjs';\n",
  'evals/demo/case-a/prompt.md': 'p'.repeat(40),
  'evals/attest/case-a.json': '{}',
  'scripts/tool.mjs': 't'.repeat(300),
  'CHANGELOG.md': 'c'.repeat(50),
  'README.md': 'r'.repeat(60),
};

const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'weight-'));
  made.push(root);
  for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text); }
  return { root, paths: Object.keys(files).sort() };
}
const flat = ({ root, paths }) => measure(root, paths).metrics;

test('frontmatter: quoted, bare and folded descriptions measure the text the agent is shown', () => {
  assert.equal(frontmatter('---\nname: a\ndescription: "x y"\n---\nbody').description, 'x y');
  assert.equal(frontmatter('---\nname: a\ndescription: x y\nlicense: MIT\n---\nbody').description, 'x y');
  assert.deepEqual(frontmatter('---\nname: a\ndescription: >-\n  x\n  y\n---\nbody\n'), { name: 'a', description: 'x y', body: 'body\n' });
});

test('measure: a skill is split into always / trigger / demand / disk bytes and a file count', () => {
  const m = flat(repo(DEMO));
  assert.equal(m['skill/demo/always'], 'demo'.length + 'Does X. Use when Y.'.length);
  assert.equal(m['skill/demo/trigger'], SKILL_MD.length - SKILL_MD.indexOf('\n# Demo'));
  assert.equal(m['skill/demo/demand'], 100);
  assert.equal(m['skill/demo/disk'], 20 + 20);
  assert.equal(m['skill/demo/files'], 4);
});

test('measure: the repo is split into harness, cases and tool-written (auto) bytes, plus totals', () => {
  const r = repo(DEMO), m = flat(r);
  assert.equal(m['repo/harness'], 300 + 60 + DEMO['tests/demo/lib.test.mjs'].length, 'a skill\'s tests are harness: they live outside the published folder');
  assert.equal(m['repo/cases'], 40);
  assert.equal(m['repo/auto'], 2 + 50, 'evidence and the changelog are written by tools');
  assert.equal(m['repo/files'], 10);
  assert.equal(m['repo/bytes'], Object.values(DEMO).reduce((n, t) => n + t.length, 0));
  assert.equal(m['repo/perSkill'], m['repo/bytes'] - m['repo/auto'], 'one skill carries every hand-written byte; what tools write is not charged to it');
  assert.equal(m['repo/maxScript'], 300, 'the largest single file under scripts/**, automation/** or skills/*/scripts/**');
  assert.deepEqual(Object.keys(m), Object.keys(m).sort(), 'metric order is stable');
});

test('measure: evidence in any amount moves no judged metric, and nothing else can hide in the tool-written class', () => {
  const catalog = '<!-- skills-catalog:start (generated) -->\n| a | b |\n<!-- skills-catalog:end -->';
  const before = flat(repo({ ...DEMO, 'README.md': `intro\n${catalog}\nend\n` }));
  const after = flat(repo({ ...DEMO, 'README.md': `intro\n${catalog.replace('| a | b |', '| a | b |\n'.repeat(500))}\nend\n`, 'evals/attest/case-a.json': 'e'.repeat(90000), 'evals/REPORT.md': 'r'.repeat(9000), 'evals/ledger.md': 'l'.repeat(900) }));
  for (const k of ['repo/harness', 'repo/cases', 'repo/perSkill', 'repo/maxScript']) assert.equal(after[k], before[k], `${k} moved with tool-written bytes`);
  assert.equal(before['repo/harness'], flat(repo(DEMO))['repo/harness'] - 60 + 'intro\n\nend\n'.length, 'the README is charged for what a person wrote in it');
  const parked = flat(repo({ ...DEMO, '.github/workflows/lib.mjs': 'x'.repeat(1000), 'evals/notes.md': 'x'.repeat(1000), 'evals/attest/gate.mjs': 'x'.repeat(1000), 'automation/big.mjs': 'x'.repeat(5000) }));
  assert.equal(parked['repo/auto'], before['repo/auto'] - catalog.length, 'only the files tools write are tool-written');
  assert.equal(parked['repo/harness'], flat(repo(DEMO))['repo/harness'] + 1000 + 5000);
  assert.equal(parked['repo/cases'], 40 + 2000);
  assert.equal(parked['repo/maxScript'], 5000);
});

test('judge: over budget, grew, unrecorded and shrunk are told apart; only the first three fail', () => {
  const metrics = { 'skill/a/always': 300, 'skill/a/trigger': 90, 'skill/a/files': 3, 'skill/b/always': 10, 'repo/auto': 999, 'repo/files': 50 };
  const rows = judge(metrics, { budgets: { always: 250, files: 4 }, baseline: { 'skill/a/always': 300, 'skill/a/trigger': 80, 'skill/a/files': 5 } });
  const by = Object.fromEntries(rows.map(r => [r.metric, r]));
  assert.match(by['skill/a/always'].verdict, /OVER BUDGET \+50/);
  assert.match(by['skill/a/trigger'].verdict, /GREW \+10/);
  assert.match(by['skill/b/always'].verdict, /UNRECORDED/);
  assert.equal(by['skill/a/files'].ok, true);
  assert.match(by['skill/a/files'].verdict, /-2/);
  assert.deepEqual([by['repo/auto'].ok, by['repo/auto'].baseline], [true, null], 'tool-written bytes are not ratcheted');
  assert.equal(by['repo/files'].budget, null, 'a per-skill budget never leaks onto a repo metric');
  assert.deepEqual(rows.filter(r => !r.ok).map(r => r.metric), ['skill/a/always', 'skill/a/trigger', 'skill/b/always']);
});

test('judge: a budget for one exact metric overrides the generic one', () => {
  const [row] = judge({ 'skill/a/disk': 500 }, { budgets: { disk: 100, 'skill/a/disk': 600 }, baseline: { 'skill/a/disk': 500 } });
  assert.deepEqual([row.budget, row.ok], [600, true]);
});

test('update: only ever lowers a recorded value; never raises one, never records a new one', () => {
  const next = update({ baseline: { a: 10, b: 10, gone: 5 } }, { a: 7, b: 12, fresh: 1 });
  assert.deepEqual(next.baseline, { a: 7, b: 10 });
});

test('raise: growth is recorded with who, why and when, appended, and refuses to be anonymous', () => {
  const cfg = { baseline: { 'skill/a/always': 10, 'skill/a/trigger': 50 }, raises: [{ when: 'x', who: 'y', why: 'z', raised: {} }] };
  const metrics = { 'skill/a/always': 12, 'skill/a/trigger': 40, 'skill/b/always': 5, 'repo/auto': 9 };
  const next = raise(cfg, metrics, { prefix: 'skill/', who: 'owner', why: 'new trigger phrase', when: '2026-12-31' });
  assert.deepEqual(next.baseline, { 'skill/a/always': 12, 'skill/a/trigger': 50, 'skill/b/always': 5 }, 'a raise never lowers and never records an unratcheted metric');
  assert.equal(next.raises.length, 2);
  assert.deepEqual(next.raises[1], { when: '2026-12-31', who: 'owner', why: 'new trigger phrase', raised: { 'skill/a/always': [10, 12], 'skill/b/always': [null, 5] } });
  assert.throws(() => raise(cfg, metrics, { prefix: 'skill/', who: '', why: 'x', when: 'd' }), /--who and --why/);
  assert.throws(() => raise(cfg, metrics, { prefix: 'skill/a/trigger', who: 'o', why: 'x', when: 'd' }), /nothing to raise/);
});

test('history: a recorded value or a budget that rose since the base needs a new raises[] entry', () => {
  const base = { budgets: { always: 250 }, baseline: { m: 10 }, raises: [{ when: 'd0', who: 'o', why: 'initial', raised: { m: [null, 10] } }] };
  const entry = raised => ({ when: 'd1', who: 'o', why: 'because', raised });
  assert.deepEqual(history(base, base), []);
  assert.deepEqual(history({ ...base, baseline: { m: 8 } }, base), [], 'shrinking needs no paperwork');
  assert.match(history({ ...base, baseline: { m: 11 } }, base)[0], /baseline\.m rose 10 -> 11/);
  assert.deepEqual(history({ ...base, baseline: { m: 11 }, raises: [...base.raises, entry({ m: [10, 11] })] }, base), []);
  assert.deepEqual(history({ ...base, baseline: { m: 11 }, raises: [...base.raises, entry({ m: [10, 12] })] }, base), [], 'raised to 12, then shrunk to 11 in the same change');
  assert.match(history({ ...base, baseline: { m: 13 }, raises: [...base.raises, entry({ m: [10, 12] })] }, base)[0], /rose 10 -> 13/, 'an entry covers growth only up to the value it names');
  assert.match(history({ ...base, baseline: { m: 10, n: 1 } }, base)[0], /baseline\.n rose unrecorded -> 1/);
  assert.match(history({ ...base, baseline: { m: 11 }, raises: [entry({ m: [10, 11] })] }, base)[0], /append-only/);
  assert.match(history({ ...base, baseline: { m: 11 }, raises: [...base.raises, { ...entry({ m: [10, 11] }), why: '' }] }, base)[0], /rose/);
  assert.match(history({ ...base, budgets: { always: 300 } }, base)[0], /budgets\.always rose 250 -> 300/);
  assert.deepEqual(history({ ...base, budgets: { always: 300 }, raises: [...base.raises, entry({ 'budget:always': [250, 300] })] }, base), []);
  assert.match(history({ ...base, budgets: { always: 250, 'skill/a/always': 400 } }, base)[0], /budgets\.skill\/a\/always rose 250 -> 400/, 'an override above the generic budget is a raise');
  assert.match(history({ ...base, budgets: {} }, base)[0], /budgets\.always rose 250 -> none/, 'deleting a budget is a raise');
  assert.deepEqual(history({ ...base, budgets: {}, raises: [...base.raises, entry({ 'budget:always': [250, null] })] }, base), []);
  assert.deepEqual(history({ ...base, budgets: { always: 200, trigger: 9 } }, base), [], 'tightening or adding a budget is free');
  assert.deepEqual(history(base, null), [], 'no ledger at the base yet: the founding entry covers what it names');
  assert.match(history({ ...base, baseline: { m: 10, n: 999999 } }, null)[0], /baseline\.n rose unrecorded -> 999999/, 'a founding baseline typed in by hand is caught too');
  assert.match(history({ ...base, baseline: { m: 999999 }, raises: [...base.raises, entry({ m: [1, null] })] }, base)[0], /rose 10 -> 999999/, 'only a budget may be raised to "none"');
});

test('malformed: a recorded value or budget that is not a number switches a check off, so it fails', () => {
  assert.deepEqual(malformed({ budgets: { always: 250 }, baseline: { m: 10 }, raises: [] }), []);
  assert.match(malformed({ baseline: { m: 'frozen' } })[0], /baseline\.m is "frozen", not a number/);
  assert.match(malformed({ budgets: { trigger: '7410 B' } })[0], /budgets\.trigger is "7410 B", not a number/);
  assert.match(malformed({ baseline: { m: -1 } })[0], /baseline\.m/);
  assert.equal(judge({ m: 20 }, { baseline: { m: 'frozen' } })[0].ok, false, 'and the row itself is never ok');
});

test('dead: a skill file that nothing reachable from SKILL.md names is dead weight', () => {
  const r = repo({ ...DEMO,
    'skills/demo/references/orphan.md': 'never linked',
    'skills/demo/scripts/old.mjs': 'export {};\n',
    'tests/demo/old.test.mjs': "import '../../skills/demo/scripts/old.mjs';\n",
  });
  assert.deepEqual(dead(r.root, r.paths), ['skills/demo/references/orphan.md', 'skills/demo/scripts/old.mjs'], 'a test outside the skill keeps nothing alive');
  const ok = repo(DEMO);
  assert.deepEqual(dead(ok.root, ok.paths), [], 'lib.mjs is live through run.mjs');
});

test('shippedTests: a published skill folder holds no test file, whatever its language or depth', () => {
  const r = repo({ ...DEMO,
    'skills/demo/scripts/lib.test.mjs': "import './lib.mjs';\n",
    'skills/demo/scripts/deep/x.test.ts': '',
    'skills/demo/scripts/fixtures/sample.mjs': 'only the test names it\n',
    'skills/demo/scripts/contest.mjs': 'not a test\n',
  });
  assert.deepEqual(shippedTests(r.paths), ['skills/demo/scripts/deep/x.test.ts', 'skills/demo/scripts/lib.test.mjs']);
  assert.deepEqual(dead(r.root, r.paths), ['skills/demo/scripts/contest.mjs', 'skills/demo/scripts/fixtures/sample.mjs'], 'a test has its own verdict, and what only a test needs is dead');
  assert.deepEqual(shippedTests(repo(DEMO).paths), [], 'tests/<skill>/ is where they live');
});

function gitRepo(files) {
  const r = repo(files);
  const git = (...a) => execFileSync('git', a, { cwd: r.root, stdio: 'pipe' });
  git('init', '-q'); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  return { ...r, git, run: (...a) => spawnSync(process.execPath, [WEIGHT, '--base', 'HEAD', ...a], { cwd: r.root, encoding: 'utf8' }) };
}

test('cli: unrecorded fails; --raise records; then green, deterministic, and --json has the documented shape', () => {
  const r = gitRepo({ ...DEMO, 'weight.json': JSON.stringify({ budgets: { always: 250, 'repo/perSkill': 100000 }, baseline: {}, raises: [] }) });
  const first = r.run();
  assert.equal(first.status, 1);
  assert.match(first.stdout, /UNRECORDED/);
  assert.equal(r.run('--raise', '--who', 'tester', '--why', 'initial baseline').status, 0, 'no prefix: every grown or new metric in one command');
  const a = r.run(), b = r.run();
  assert.equal(a.status, 0, a.stdout + a.stderr);
  assert.equal(a.stdout, b.stdout);
  assert.match(a.stdout, /metric +value +budget +baseline +verdict/);
  const json = JSON.parse(r.run('--json').stdout);
  assert.equal(json.ok, true);
  assert.deepEqual(Object.keys(json.skills.demo), ['always', 'trigger', 'demand', 'disk', 'files']);
  assert.equal(json.repo.files, 11);
  assert.deepEqual(Object.keys(json.rows[0]), ['metric', 'value', 'budget', 'baseline', 'verdict', 'ok']);
  assert.deepEqual([json.dead, json.tests, json.problems], [[], [], []]);
});

test('cli: growth fails until raised with a reason; a shrink is locked in by --update and cannot be undone by hand', () => {
  const r = gitRepo({ ...DEMO, 'weight.json': JSON.stringify({ budgets: {}, baseline: {}, raises: [] }) });
  r.run('--raise', '', '--who', 'tester', '--why', 'initial baseline');
  r.git('add', '.'); r.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'baseline');
  const cfg = () => JSON.parse(readFileSync(join(r.root, 'weight.json'), 'utf8'));

  writeFileSync(join(r.root, 'skills/demo/references/guide.md'), 'g'.repeat(150));
  const grown = r.run();
  assert.equal(grown.status, 1);
  assert.match(grown.stdout, /skill\/demo\/demand +150 +- +100 +GREW \+50/);
  assert.equal(r.run('--update').status, 1, '--update cannot absorb growth');
  assert.equal(cfg().baseline['skill/demo/demand'], 100);
  assert.equal(r.run('--raise', 'skill/demo/demand', '--why', 'no name').status, 1, 'a raise without --who is refused');
  assert.equal(r.run('--raise', 'skill/demo/demand', '--who', 'tester', '--why', 'guide gained a worked example').status, 0);
  assert.equal(cfg().raises.at(-1).why, 'guide gained a worked example');

  writeFileSync(join(r.root, 'skills/demo/references/guide.md'), 'g'.repeat(30));
  assert.equal(r.run('--update').status, 0);
  assert.equal(cfg().baseline['skill/demo/demand'], 30);
  r.git('add', '.'); r.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'shrunk');
  const forged = cfg(); forged.baseline['skill/demo/demand'] = 5000;
  writeFileSync(join(r.root, 'weight.json'), JSON.stringify(forged));
  const silent = r.run();
  assert.equal(silent.status, 1, 'hand-editing the recorded value back up is caught against the base commit');
  assert.match(silent.stdout, /baseline\.skill\/demo\/demand rose 30 -> 5000 without/);
});

test('cli: a dead file, a test inside a skill and an unreadable base ref each fail the check', () => {
  const r = gitRepo({ ...DEMO, 'skills/demo/references/orphan.md': 'x', 'weight.json': JSON.stringify({ budgets: {}, baseline: {}, raises: [] }) });
  r.run('--raise', '', '--who', 't', '--why', 'initial');
  const out = r.run();
  assert.equal(out.status, 1);
  assert.match(out.stdout, /dead +skills\/demo\/references\/orphan\.md/);
  const t = gitRepo({ ...DEMO, 'skills/demo/scripts/lib.test.mjs': "import './lib.mjs';\n", 'weight.json': JSON.stringify({ budgets: {}, baseline: {}, raises: [] }) });
  t.run('--raise', '', '--who', 't', '--why', 'initial');
  const shipped = t.run();
  assert.equal(shipped.status, 1);
  assert.match(shipped.stdout, /^test {2}skills\/demo\/scripts\/lib\.test\.mjs {2}\(a published skill ships no tests: move it to tests\/demo\/\)$/m);
  assert.match(shipped.stdout, /^weight: FAIL - 0 over budget, 0 grew, 0 unrecorded, 0 dead, 1 tests in skills, 0 history$/m);
  assert.deepEqual(JSON.parse(t.run('--json').stdout).tests, ['skills/demo/scripts/lib.test.mjs']);
  const noBase = spawnSync(process.execPath, [WEIGHT, '--base', 'origin/nope'], { cwd: r.root, encoding: 'utf8' });
  assert.equal(noBase.status, 1);
  assert.match(noBase.stdout, /origin\/nope/);
});

test('this repository: the measurement runs, covers every skill, and is byte-identical run to run', () => {
  const run = () => spawnSync(process.execPath, [WEIGHT, '--json'], { cwd: ROOT, encoding: 'utf8' });
  const a = run(), json = JSON.parse(a.stdout);
  assert.deepEqual(Object.keys(json.skills), execFileSync('ls', [join(ROOT, 'skills')], { encoding: 'utf8' }).split('\n').filter(Boolean).sort());
  assert.equal(a.stdout, run().stdout);
  assert.ok(readFileSync(WEIGHT, 'utf8').split('\n').length <= 250, 'the weight tool is itself an exemplar of the tenet');
});

// ---- ablate: the measured half ("does every file earn its bytes?"), against a stub runner ----

test('variants: one per reference file and one per SKILL.md section, heaviest first', () => {
  const r = repo(DEMO);
  const v = variants(join(r.root, 'skills/demo'));
  assert.deepEqual(v.map(x => x.id), ['file:references/guide.md', 'section:Steps', 'section:Extras']);
  assert.equal(v[0].bytes, 100);
  assert.equal(v[2].bytes, '## Extras\n\nNothing.\n'.length);
  const nested = repo({ 'skills/n/SKILL.md': '---\nname: n\ndescription: d\n---\n## A\nintro\n### A1\nbody\n```md\n## not a heading\n```\n## B\nend\n' });
  assert.deepEqual(variants(join(nested.root, 'skills/n')).map(x => [x.id, x.bytes]), [['section:A1', 39], ['section:A', 11], ['section:B', 9]], 'cut at ## and ###; a heading inside a fence stays put');
});

test('ablate: a removal that does not lower any case score is reported as dead weight', () => {
  const r = repo({ ...DEMO, 'evals/demo/case-b/prompt.md': 'p' });
  const calls = [];
  const run = ({ caseDir, skillDir }) => {
    calls.push([caseDir.split('/').pop(), existsSync(join(skillDir, 'references/guide.md')), readFileSync(join(skillDir, 'SKILL.md'), 'utf8').includes('## Steps')]);
    return { score: readFileSync(join(skillDir, 'SKILL.md'), 'utf8').includes('## Steps') ? 1 : 0.4, costUsd: 0.5 };
  };
  const out = ablate({ root: r.root, skill: 'demo', maxCostUsd: 100, run });
  assert.equal(calls.length, 2 * 4, 'two cases x (full skill + three variants)');
  assert.deepEqual(out.results.map(v => [v.id, v.verdict]), [['file:references/guide.md', 'DEAD WEIGHT'], ['section:Steps', 'earns its bytes'], ['section:Extras', 'DEAD WEIGHT']]);
  assert.equal(out.costUsd, 4);
  assert.equal(out.deadBytes, 100 + '## Extras\n\nNothing.\n'.length);
});

test('ablate: stops before the spend cap is crossed and says what it did not measure', () => {
  const r = repo(DEMO);
  const out = ablate({ root: r.root, skill: 'demo', maxCostUsd: 1.2, run: () => ({ score: 1, costUsd: 0.5 }) });
  assert.equal(out.costUsd, 1, 'a third run could take the total to 1.5');
  assert.deepEqual(out.results.map(v => v.verdict), ['DEAD WEIGHT', 'not measured (spend cap)', 'not measured (spend cap)']);
  const two = repo({ ...DEMO, 'evals/demo/case-b/prompt.md': 'p' });
  const mid = ablate({ root: two.root, skill: 'demo', maxCostUsd: 0.8, run: () => ({ score: 1, costUsd: 0.5 }) });
  assert.deepEqual([mid.costUsd, mid.full, ...new Set(mid.results.map(v => v.verdict))], [0.5, null, 'not measured (spend cap)'], 'the cap holds between the cases of one variant too');
});

test('ablate: a run that errored proves nothing, and a failed full-skill run measures no variant', () => {
  const r = repo(DEMO);
  const flaky = ({ skillDir }) => (existsSync(join(skillDir, 'references/guide.md')) ? { score: 1, costUsd: 0.1 } : { score: 0, costUsd: 0.1, errors: ['agent timed out'] });
  assert.deepEqual(ablate({ root: r.root, skill: 'demo', maxCostUsd: 9, run: flaky }).results.map(v => v.verdict), ['not measured (runner error)', 'DEAD WEIGHT', 'DEAD WEIGHT']);
  const broken = ablate({ root: r.root, skill: 'demo', maxCostUsd: 9, run: () => ({ costUsd: 0.1, errors: ['boom'] }) });
  assert.deepEqual([broken.full, broken.deadBytes, ...new Set(broken.results.map(v => v.verdict))], [null, 0, 'not measured (runner error)']);
  assert.equal(existsSync(join(r.root, 'skills/demo/references/guide.md')), true, 'the real skill is never touched');
});

test('ablate cli: --dry-run prints the plan and spends nothing; a real run needs --max-cost-usd; --runner is the seam', () => {
  const r = repo({ ...DEMO,
    'stub-runner.mjs': "import { writeFileSync, appendFileSync, existsSync } from 'node:fs';\nconst a = process.argv.slice(2), at = f => a[a.indexOf(f) + 1];\nappendFileSync('calls.log', JSON.stringify(a) + '\\n');\nwriteFileSync(at('--out'), JSON.stringify({ score: existsSync(at('--skill') + '/references/guide.md') ? 1 : 0.5, costUsd: 0.01, model: at('--model') }));\n",
  });
  const run = (...a) => spawnSync(process.execPath, [ABLATE, 'demo', ...a], { cwd: r.root, encoding: 'utf8' });
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /4 runner invocations, with-skill arm only/);
  assert.match(dry.stdout, /file:references\/guide\.md/);
  const uncapped = run('--runner', 'stub-runner.mjs');
  assert.equal(uncapped.status, 1);
  assert.match(uncapped.stderr, /refusing to spend without --max-cost-usd/, 'refused for the cap, not for a runner it could not find');
  assert.equal(existsSync(join(r.root, 'calls.log')), false, 'and nothing ran');
  const real = run('--max-cost-usd', '1', '--runner', 'stub-runner.mjs', '--model', 'm1', '--json');
  assert.equal(real.status, 0, real.stderr);
  const json = JSON.parse(real.stdout);
  assert.deepEqual(json.results.map(v => v.verdict), ['earns its bytes', 'DEAD WEIGHT', 'DEAD WEIGHT']);
  assert.equal(json.costUsd, 0.04);
  const calls = readFileSync(join(r.root, 'calls.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(calls.length, 4);
  for (const a of calls) {
    assert.ok(a.includes('--with-only'), 'a variant is compared with the full skill, never with no skill: the without arm is never bought');
    assert.deepEqual(a.flatMap((x, i) => (x === '--hide' ? [a[i + 1]] : [])), [join(r.root, 'evals'), join(r.root, 'tests')], 'the cases and the skills\' tests are look-alike answers');
    assert.deepEqual(a.slice(a.indexOf('--model'), a.indexOf('--model') + 2), ['--model', 'm1']);
  }
});
