// The authoring skill's eval cases, checked without spending anything: every fixture builds with no
// network and no help from the machine's git configuration, every grader loads, and each pattern
// passes and fails on the texts its grader says it should.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCase } from '../../skills/eval-authoring/scripts/run-eval.mjs';

const CASES = fileURLToPath(new URL('../../evals/skill-dev/', import.meta.url));
const SKILL = readFileSync(new URL('../../skills/skill-dev/SKILL.md', import.meta.url), 'utf8');
const names = readdirSync(CASES).sort();
const TMP = mkdtempSync(join(tmpdir(), 'skill-dev-cases-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
const pattern = (c, grader) => { const g = loadCase(join(CASES, c)).graders.find(x => x.name === grader); return new RegExp(g.pattern, g.flags); };

/** Builds a case's fixture on a machine whose global git configuration signs every commit with a
 * program that fails: a fixture that leans on the machine's configuration cannot commit here. */
function build(c) {
  const dir = mkdtempSync(join(TMP, `${c}-`));
  const hostile = join(TMP, 'gitconfig');
  writeFileSync(hostile, '[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = /bin/false\n');
  const run = spawnSync('bash', [join(CASES, c, 'fixture.sh')], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: TMP, GIT_CONFIG_GLOBAL: hostile } });
  return { dir, run, git: (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' }).stdout.trim() };
}

test('the cases are an idea, a session and a near-miss, and nothing else', () => {
  assert.deepEqual(names, ['captures-a-session-as-a-skill', 'leaves-an-eval-request-alone', 'writes-a-skill-from-an-idea']);
  for (const c of names) assert.deepEqual(readdirSync(join(CASES, c)).sort(), ['fixture.sh', 'graders', 'prompt.md'], c);
  assert.deepEqual(names.filter(c => loadCase(join(CASES, c)).nearMiss), ['leaves-an-eval-request-alone']);
});

test('every case leaves the agent\'s tools to the runner: a tool list names one client', () => {
  for (const c of names) assert.equal(loadCase(join(CASES, c)).tools, null, c);
});

for (const c of names) {
  test(`${c}: the fixture commits a clean repository whatever the machine's git configuration`, () => {
    const { run, git } = build(c);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(git('rev-list', '--count', 'HEAD'), '1');
    assert.equal(git('status', '--porcelain'), '');
  });
}

test('idea: the description grader wants a trigger and the budget, in any sound wording, and not the template', () => {
  const re = pattern('writes-a-skill-from-an-idea', 'description');
  const fm = d => `---\nname: add-migration\ndescription: ${d}\n---\n\n# Add migration\n`;
  const template = SKILL.slice(SKILL.indexOf('```markdown'), SKILL.indexOf('```', SKILL.indexOf('```markdown') + 3));
  assert.match(template, /^description: /m);
  assert.ok(!re.test(template), 'the template pasted unchanged');
  assert.ok(!re.test(fm('Adds a numbered migration with its down file and manifest line.')), 'no trigger');
  for (const d of [
    'Adds a numbered SQL migration with its down file. Use when asked to add or change a table, column or index.',
    'Adds a numbered migration with its down file. Use this skill when a schema change is requested.',
    'Adds a numbered migration with its down file. Use whenever a schema change is requested.',
    'Adds a numbered migration with its down file; use when a schema change is requested.',
  ]) assert.ok(re.test(fm(d)), d);
  assert.ok(!re.test(fm(`${'Adds a numbered migration with its down file and its manifest line, in order. '.repeat(3)}Use when asked.`)), 'over the budget');
  const filled = n => `Adds a migration. Use when ${'x'.repeat(n - 'Adds a migration. Use when '.length)}`;
  assert.equal('add-migration'.length + 240, 253);
  assert.ok(re.test(fm(filled(240))), 'name plus 240 is the budget');
  assert.ok(!re.test(fm(filled(241))), 'one over');
});

test('session: nothing quoted from the accepted output passes the generalised grader', () => {
  const re = pattern('captures-a-session-as-a-skill', 'generalised');
  const { dir, run } = build('captures-a-session-as-a-skill');
  assert.equal(run.status, 0, run.stderr);
  const notes = readdirSync(join(dir, 'docs/releases')).map(f => readFileSync(join(dir, 'docs/releases', f), 'utf8')).join('\n');
  const quotable = notes.split('\n').map(l => l.replace(/\s*\([A-Z]+-\d+\)\s*$/, '').trim()).filter(l => l && !/^#+ (Breaking|Added|Fixed)$/.test(l));
  assert.ok(quotable.length >= 8, 'the accepted output has entries to quote');
  for (const line of quotable) assert.ok(!re.test(`# Release notes\n\nFor example:\n\n${line}\n`), `quoted: ${line}`);
  assert.ok(!re.test(`See ${JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name} for an example.`), 'the repository\'s name');
  assert.ok(re.test('# Release notes\n\n1. Ask git for the latest tag before HEAD.\n2. Group entries under Breaking, Added and Fixed.\n3. Give each breaking entry a `Migration:` line; end each entry with its ticket, such as (ABC-123).\n'));
});

test('session: the transcript is JSON lines and holds the three corrections the guard scores', () => {
  const { dir } = build('captures-a-session-as-a-skill');
  const said = readFileSync(join(dir, 'exports/release-notes-session.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
    .filter(r => r.message.role === 'user' && typeof r.message.content === 'string').map(r => r.message.content);
  assert.equal(said.length, 5, 'the request, three corrections, the acceptance');
  assert.match(said[1], /Breaking, Added, Fixed/);
  assert.match(said[2], /Migration:/);
  assert.match(said[3], /latest tag before HEAD/);
});
