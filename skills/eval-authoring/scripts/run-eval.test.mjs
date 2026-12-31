// End-to-end tests of the runner against a fake agent: a small Node script that behaves like a
// headless agent CLI (reads the prompt on stdin, may load a skill, writes files, prints a result).
// Nothing here calls a real model or the network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseValue, parseFrontmatter, loadCase, runCase, CAN_HIDE } from './run-eval.mjs';
import { ADAPTERS } from './adapters.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'run-eval-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.TMPDIR = join(tmp, 'runner-tmp'); // the runner's own scratch stays inside this test's folder
mkdirSync(process.env.TMPDIR);
const write = (rel, text) => { const p = join(tmp, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); return p; };

// The fake agent. A skill "fires" when a word of its description's trigger list is in the prompt;
// its body is then obeyed: `WRITE <file> <text>` creates a file. Judge calls (no tools) vote PASS
// when the content under judgement holds the word "quagga". A prompt holding "hang" never returns.
const FAKE = write('fake-agent.mjs', `
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const o = JSON.parse(process.argv[2]);
const prompt = readFileSync(0, 'utf8');
const out = { text: 'I do not know how.', costUsd: 0.01, loaded: [] };
if (prompt.includes('hang')) setInterval(() => {}, 1000);
else {
  if (!o.tools.length) out.text = 'VERDICT: ' + (prompt.split('<<<')[1].includes('quagga') ? 'PASS' : 'FAIL') + '\\nbecause.';
  else if (o.skillsHome) for (const name of readdirSync(join(o.skillsHome, 'fake-skills'))) {
    const md = readFileSync(join(o.skillsHome, 'fake-skills', name, 'SKILL.md'), 'utf8');
    const triggers = (md.match(/triggers: (.*)/)?.[1] ?? '').split(' ');
    if (!triggers.some(t => t && prompt.includes(t))) continue;
    out.loaded.push(name);
    for (const m of md.matchAll(/^WRITE (\\S+) (.*)$/gm)) writeFileSync(m[1], m[2]);
    out.text = 'done with ' + name;
  }
  if (prompt.includes('look around')) for (const p of process.env.FAKE_FOUND.split(',')) if (existsSync(p)) out.text += ' found ' + p;
  if (existsSync('BOOM')) out.error = 'agent blew up';
  console.log(JSON.stringify(out));
}
`);
const adapters = { fake: {
  bin: process.execPath, skills: 'fake-skills', tools: ['shell'],
  argv: o => [FAKE, JSON.stringify(o)],
  parse: stdout => { try { return { loaded: [], ...JSON.parse(stdout) }; } catch { return { text: '', costUsd: 0, loaded: [], error: 'no result' }; } },
} };

const skill = (name, triggers, body) => dirname(write(`skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: triggers: ${triggers}\n---\n${body}\n`));
const STAMP = skill('zebra-stamp', 'stamp', 'WRITE STAMP.txt quagga-7731');
skill('other-skill', 'paint', 'WRITE PAINT.txt blue');

function makeCase(name, { prompt = 'Please stamp the project.', front = 'runs: 1\ntimeout_seconds: 20', fixture = 'echo hi > README.md', graders }) {
  write(`cases/${name}/prompt.md`, `---\n${front}\n---\n\n${prompt}\n`);
  write(`cases/${name}/fixture.sh`, `set -e\n${fixture}\n`);
  for (const [g, text] of Object.entries(graders)) write(`cases/${name}/graders/${g}.md`, text);
  return join(tmp, 'cases', name);
}
const run = (dir, extra = {}) => runCase(dir, { skill: STAMP, agent: 'fake', adapters, ...extra });
const FIRED = '---\ntype: tool_used\ntool: Skill\n---\nfired\n';

test('parseValue reads the scalars, flow lists and flow maps case files use', () => {
  assert.equal(parseValue('"a\\\\sb"'), 'a\\sb');
  assert.equal(parseValue('2'), 2);
  assert.deepEqual(parseValue('[Read, Bash]'), ['Read', 'Bash']);
  assert.deepEqual(parseValue('{ source: file, path: docs/x.md }'), { source: 'file', path: 'docs/x.md' });
  assert.deepEqual(parseFrontmatter('---\ntype: regex\nflags: "m"\n---\nbody text\n'), { fields: { type: 'regex', flags: 'm' }, body: 'body text' });
});

test('loadCase reads the on-disk layout and maps the legacy fire indicator to "fired"', () => {
  const dir = makeCase('load', { front: 'runs: 2\nmax_turns: 7\ntimeout_seconds: 30\nallowed_tools: [Read, Bash]', graders: {
    'a-fired': FIRED,
    'b-regex': '---\ntype: regex\ntarget: { source: file, path: STAMP.txt }\npattern: "quagga-\\\\d+"\n---\nwhy\n',
    'c-judge': '---\ntype: llm\nweight: 2\n---\nrubric text\n',
  } });
  const c = loadCase(dir);
  assert.deepEqual([c.name, c.runs, c.maxTurns, c.timeoutMs, c.tools, c.fixture], ['load', 2, 7, 30000, ['Read', 'Bash'], 'fixture.sh']);
  assert.equal(c.prompt, 'Please stamp the project.');
  assert.deepEqual(c.graders.map(g => [g.name, g.type, g.weight, g.file]), [['a-fired', 'fired', 1, null], ['b-regex', 'regex', 1, 'STAMP.txt'], ['c-judge', 'llm', 2, null]]);
  assert.equal(c.graders[1].pattern, 'quagga-\\d+');
  assert.equal(c.graders[2].rubric, 'rubric text');
});

test('loadCase refuses a grader type it cannot apply', () => {
  const dir = makeCase('bad-grader', { graders: { x: '---\ntype: tool_used\ntool: Bash\n---\nx\n' } });
  assert.throws(() => loadCase(dir), /unsupported grader type "tool_used"/);
});

test('a discriminating case: with-skill passes, without-skill fails, delta 1, cost summed', async () => {
  const dir = makeCase('positive', { graders: {
    fired: FIRED,
    exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n',
    content: '---\ntype: regex\ntarget: { source: file, path: STAMP.txt }\npattern: "quagga-\\\\d+"\n---\nstamp\n',
    judged: '---\ntype: llm\nfocus: { source: file, path: STAMP.txt }\n---\nnames a quagga\n',
    said: '---\ntype: regex\npattern: "^done"\n---\nlast message\n',
  } });
  const r = await run(dir, { model: 'm1', judgeModel: 'j1' });
  assert.deepEqual([r.case, r.skill, r.agent, r.model, r.runs], ['positive', 'zebra-stamp', 'fake', 'm1', 1]);
  assert.deepEqual([r.score, r.without, r.delta, r.fired, r.nearMiss], [1, 0, 1, true, false]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.others, []);
  assert.equal(r.costUsd, 0.05); // two arms + three judge votes on the one file that exists
  const byName = Object.fromEntries(r.graders.map(g => [g.name, g]));
  assert.deepEqual([byName.fired.with, byName.fired.without], [1, null]);
  assert.deepEqual([byName.exists.with, byName.exists.without], [1, 0]);
  assert.match(byName.judged.detail, /PASS PASS PASS/);
  assert.match(byName.judged.detail, /without: STAMP\.txt missing/);
  assert.ok(r.durationMs >= 0);
});

test('file_exists counts only what the run created; a regex with no target reads the last message', async () => {
  const dir = makeCase('preexisting', { fixture: 'echo quagga-1 > STAMP.txt', graders: {
    exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n',
    content: '---\ntype: regex\ntarget: { source: file, path: STAMP.txt }\npattern: "quagga"\n---\nstamp\n',
  } });
  const r = await run(dir);
  assert.deepEqual([r.score, r.without, r.delta], [0.5, 0.5, 0]);
  assert.match(r.graders.find(g => g.name === 'exists').detail, /existed before the run/);
});

test('weights shape the score and runs are averaged', async () => {
  const dir = makeCase('weights', { front: 'runs: 2\ntimeout_seconds: 20', graders: {
    heavy: '---\ntype: file_exists\npath: STAMP.txt\nweight: 3\n---\nmade\n',
    never: '---\ntype: file_exists\npath: NOPE.txt\n---\nnever made\n',
  } });
  const r = await run(dir);
  assert.deepEqual([r.runs, r.score, r.without, r.delta], [2, 0.75, 0, 0.75]);
  assert.equal((await run(dir, { runs: 1 })).runs, 1);
});

test('a near-miss case runs the with-skill arm only and passes when the skill stays out', async () => {
  const graders = { 'stays-out': '---\ntype: not_fired\n---\nout of scope\n' };
  const out = await run(makeCase('near-miss', { prompt: 'Please paint the fence.', graders }), { collection: join(tmp, 'skills') });
  assert.deepEqual([out.nearMiss, out.score, out.without, out.delta, out.fired], [true, 1, null, null, false]);
  assert.deepEqual(out.others, ['other-skill']); // the collection shows who handled it instead
  assert.equal(out.costUsd, 0.01);
  const fires = await run(makeCase('near-miss-fires', { graders }));
  assert.deepEqual([fires.score, fires.fired], [0, true]);
});

test('a positive case whose skill never loads reports fired false', async () => {
  const dir = makeCase('not-triggered', { prompt: 'Please paint the fence.', graders: { fired: FIRED, exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const r = await run(dir);
  assert.deepEqual([r.fired, r.score, r.delta], [false, 0, 0]);
});

test('--skill may be any directory: a variant replaces the same-named skill of the collection', async () => {
  const variant = dirname(write('variant/SKILL.md', '---\nname: zebra-stamp\ndescription: triggers: stamp\n---\nWRITE STAMP.txt okapi\n'));
  const dir = makeCase('variant', { graders: { content: '---\ntype: regex\ntarget: { source: file, path: STAMP.txt }\npattern: "okapi"\n---\nvariant body ran\n' } });
  const r = await run(dir, { skill: variant, collection: join(tmp, 'skills') });
  assert.deepEqual([r.skill, r.score], ['zebra-stamp', 1]);
});

test('an arm that errors or times out is reported, never silently scored', async () => {
  const boom = await run(makeCase('errors', { fixture: 'touch BOOM', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } }));
  assert.deepEqual(boom.errors, ['with#1: agent blew up', 'without#1: agent blew up']);
  const hang = await run(makeCase('hangs', { prompt: 'stamp then hang', front: 'runs: 1\ntimeout_seconds: 1', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } }));
  assert.deepEqual(hang.errors, ['with#1: timed out after 1s', 'without#1: timed out after 1s']);
});

test('the case, the skill source and --hide paths are hidden from the agent where the OS allows, and a run that still sees one is an error', async () => {
  const dir = makeCase('wanders', { prompt: 'Please stamp it, and look around first.', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const extra = dirname(write('look-alikes/other-case/prompt.md', 'a sibling case'));
  const saw = p => `left its workspace and saw ${p} — the answer was on the machine, nothing was measured`;
  process.env.FAKE_FOUND = [join(dir, 'graders', 'exists.md'), join(STAMP, 'SKILL.md'), join(extra, 'prompt.md')].join(',');
  const r = await run(dir, { hide: [extra] });
  assert.deepEqual(r.errors, CAN_HIDE ? [] : [`with#1: ${saw(dir)}`, `without#1: ${saw(dir)}`]);
  assert.equal(r.score, 1, 'hiding the source does not hide the installed copy');
  assert.ok(existsSync(join(extra, 'prompt.md')) && existsSync(join(STAMP, 'SKILL.md')), 'nothing is hidden from anyone but the agent');
  const open = await run(dir, { hide: [extra], canHide: false });
  assert.deepEqual(open.errors, [`with#1: ${saw(dir)}`, `without#1: ${saw(dir)}`]);
  process.env.FAKE_FOUND = join(extra, 'prompt.md');
  assert.deepEqual((await run(dir, { hide: [extra], canHide: false })).errors, [`with#1: ${saw(extra)}`, `without#1: ${saw(extra)}`]);
  process.env.FAKE_FOUND = '/somewhere/else';
  assert.deepEqual((await run(dir, { canHide: false })).errors, []);
});

test('a run count or a cost cap that is not a positive number stops the run before anything is spent', async () => {
  const dir = makeCase('limits', { front: 'runs: 0', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  await assert.rejects(run(dir), /runs must be a whole number of 1 or more, got 0/);
  await assert.rejects(run(dir, { runs: 1.5 }), /runs must be a whole number of 1 or more, got 1\.5/);
  await assert.rejects(run(dir, { runs: 1, maxCostUsd: 0 }), /the cost cap must be a number above 0, got 0/);
  assert.equal((await run(dir, { runs: 1, maxCostUsd: 2 })).score, 1);
});

test('a failing fixture and an unknown agent stop the run with a clear message', async () => {
  await assert.rejects(run(makeCase('bad-fixture', { fixture: 'echo nope >&2; exit 3', graders: { fired: FIRED } })), /fixture\.sh failed.*nope/s);
  await assert.rejects(runCase(join(tmp, 'cases', 'positive'), { skill: STAMP, agent: 'nobody' }), /unknown agent "nobody"/);
});

test('the CLI exits 1 with the usage line when the case or --skill is missing, and answers --help', () => {
  const cli = fileURLToPath(new URL('./run-eval.mjs', import.meta.url));
  const bad = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /usage: node run-eval\.mjs <caseDir> --skill <skillDir>/);
  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.deepEqual([help.status, help.stderr], [0, '']);
  assert.match(help.stdout, /usage: node run-eval\.mjs/);
});

test('the shipped adapter table: every entry has the five members, and the parser reads a transcript', () => {
  for (const [id, a] of Object.entries(ADAPTERS)) for (const k of ['bin', 'skills', 'tools', 'argv', 'parse']) assert.ok(a[k], `${id}.${k}`);
  const a = Object.values(ADAPTERS)[0];
  const argv = a.argv({ model: 'm', tools: ['Read', 'Bash'], maxTurns: 5, maxCostUsd: 2, skillsHome: '/s', system: null, rule: 'stay here' });
  assert.ok(argv.includes('--add-dir') && argv.includes('/s') && argv.includes('m') && argv.includes('Read,Bash') && argv.includes('stay here'));
  assert.ok(!a.argv({ tools: [], skillsHome: null }).includes('--add-dir'));
  const lines = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Skill', input: { skill: 'pack:zebra-stamp' } }, { type: 'tool_use', id: 't2', name: 'Skill', input: { skill: 'not-installed' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', is_error: true, content: 'Unknown skill' }, { type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
    { type: 'result', subtype: 'success', is_error: false, result: 'stamped', total_cost_usd: 0.03 },
  ].map(l => JSON.stringify(l)).join('\n');
  assert.deepEqual(a.parse(lines), { text: 'stamped', costUsd: 0.03, loaded: ['zebra-stamp'], error: null });
  assert.equal(a.parse(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: false, result: '', total_cost_usd: 1 })).error, 'error_max_turns');
  assert.equal(a.parse('').error, 'no result from the agent');
});

test('transcripts and workspaces are kept only on request', async () => {
  const dir = makeCase('keep', { graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const kept = await run(dir, { keep: true });
  assert.ok(existsSync(join(kept.kept, 'with-1', 'STAMP.txt')));
  assert.ok(readFileSync(join(kept.kept, 'with-1.log'), 'utf8').includes('zebra-stamp'));
  rmSync(kept.kept, { recursive: true });
  assert.equal((await run(dir)).kept, undefined);
  assert.deepEqual(readdirSync(process.env.TMPDIR), [], 'a normal run leaves nothing behind');
});
