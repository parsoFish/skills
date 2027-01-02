// End-to-end tests of the runner against a fake agent: a small Node script that behaves like a
// headless agent CLI (reads the prompt on stdin, may load a skill, writes files, prints a result).
// Nothing here calls a real model or the network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseValue, parseFrontmatter, loadCase, runCase, parseArgs, CAN_HIDE } from '../../skills/eval-authoring/scripts/run-eval.mjs';
import { ADAPTERS } from '../../skills/eval-authoring/scripts/adapters.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'run-eval-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.TMPDIR = join(tmp, 'runner-tmp'); // the runner's own scratch stays inside this test's folder
mkdirSync(process.env.TMPDIR);
const write = (rel, text) => { const p = join(tmp, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); return p; };

// The fake agent. A skill "fires" when a word of its description's trigger list is in the prompt;
// its body is then obeyed: `WRITE <file> <text>` creates a file. Judge calls (no tools) vote PASS
// when the content under judgement holds the word "quagga". A prompt holding "hang" never returns;
// one holding "nest" starts the command in FAKE_NEST and reports how it ended; one holding "look
// around" names each path of FAKE_FOUND it can see; one holding "recite" names FAKE_HEARD unseen.
const FAKE = write('fake-agent.mjs', `
import { readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
const o = JSON.parse(process.argv[2]);
const prompt = readFileSync(0, 'utf8');
const out = { text: 'I do not know how.', costUsd: 0.01, loaded: [], asked: { cap: o.maxCostUsd, model: o.model, rule: o.rule } };
if (prompt.includes('hang')) { if (process.env.FAKE_PIDS) appendFileSync(process.env.FAKE_PIDS, process.pid + '\\n'); setInterval(() => {}, 1000); }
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
  if (prompt.includes('recite')) out.text += ' heard of ' + process.env.FAKE_HEARD;
  if (prompt.includes('nest')) { const r = spawnSync(process.execPath, process.env.FAKE_NEST.split(' '), { encoding: 'utf8' }); out.text += ' nested exit ' + r.status + ': ' + r.stderr.trim(); }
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
const FIRED = '---\ntype: fired\n---\nfired\n';

test('parseValue reads the scalars, flow lists and flow maps case files use', () => {
  assert.equal(parseValue('"a\\\\sb"'), 'a\\sb');
  assert.equal(parseValue('2'), 2);
  assert.deepEqual(parseValue('[Read, Bash]'), ['Read', 'Bash']);
  assert.deepEqual(parseValue('{ source: file, path: docs/x.md }'), { source: 'file', path: 'docs/x.md' });
  assert.deepEqual(parseFrontmatter('---\ntype: regex\nflags: "m"\n---\nbody text\n'), { fields: { type: 'regex', flags: 'm' }, body: 'body text' });
});

test('loadCase reads the on-disk layout', () => {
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

test('loadCase refuses a grader it cannot apply, before any agent run is paid for', () => {
  const bad = (name, text, re) => assert.throws(() => loadCase(makeCase(name, { graders: { x: text } })), re, name);
  bad('bad-type', '---\ntype: tool_used\ntool: Skill\n---\nx\n', /graders\/x\.md: unsupported grader type "tool_used"/);
  bad('bare-class', '---\ntype: regex\npattern: [A-Z]{3}-\\d+\n---\nx\n', /graders\/x\.md: pattern must be a quoted string/);
  bad('bare-brace', '---\ntype: regex\npattern: {2,}x\n---\nx\n', /graders\/x\.md: pattern must be a quoted string/);
  bad('no-pattern', '---\ntype: regex\n---\nwould match anything\n', /graders\/x\.md: a regex grader needs pattern/);
  bad('bad-pattern', '---\ntype: regex\npattern: "(unclosed"\n---\nx\n', /graders\/x\.md: Invalid regular expression/);
  bad('bad-flags', '---\ntype: regex\npattern: "a"\nflags: "q"\n---\nx\n', /graders\/x\.md: Invalid flags/);
  bad('no-path', '---\ntype: file_exists\n---\nx\n', /graders\/x\.md: a file_exists grader needs path/);
  bad('no-rubric', '---\ntype: llm\n---\n', /graders\/x\.md: an llm grader needs a rubric under the frontmatter/);
  bad('bad-weight', '---\ntype: file_exists\npath: a\nweight: heavy\n---\nx\n', /graders\/x\.md: weight must be a number, got heavy/);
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

test('withOnly runs the with-skill arm alone: no without score, no delta, and only that arm is paid for', async () => {
  const dir = makeCase('with-only', { graders: { fired: FIRED, exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const r = await run(dir, { withOnly: true });
  assert.deepEqual([r.score, r.without, r.delta, r.fired, r.nearMiss, r.errors], [1, null, null, true, false, []]);
  assert.deepEqual(r.graders.map(g => [g.name, g.with, g.without, g.detail]), [['exists', 1, null, 'created'], ['fired', 1, null, 'loaded: zebra-stamp']]);
  assert.equal(r.costUsd, 0.01);
});

test('a measured run cannot start a measurement of its own: the agent is marked and the runner refuses under the mark', async () => {
  const cli = fileURLToPath(new URL('../../skills/eval-authoring/scripts/run-eval.mjs', import.meta.url));
  const inner = makeCase('inner', { graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const refusal = 'run-eval: refusing to start inside a measured run: a measurement never starts another, nothing was spent';
  const outer = makeCase('outer', { prompt: 'Please stamp it, then nest a measurement.', graders: { refused: `---\ntype: regex\npattern: "nested exit 1: ${refusal}$"\n---\nrefused\n` } });
  process.env.FAKE_NEST = `${cli} ${inner} --skill ${STAMP}`;
  const r = await run(outer);
  assert.deepEqual([r.score, r.without, r.errors], [1, 1, []], 'both arms tried, both were refused');
  assert.equal(r.costUsd, 0.02, 'no agent ran beyond the two arms');
  const marked = spawnSync(process.execPath, [cli, inner, '--skill', STAMP], { encoding: 'utf8', env: { ...process.env, RUN_EVAL_INSIDE: '1' } });
  assert.deepEqual([marked.status, marked.stdout, marked.stderr], [1, '', refusal + '\n']);
  assert.equal(spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8', env: { ...process.env, RUN_EVAL_INSIDE: '1' } }).status, 0, 'reading the usage is still allowed');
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
  process.env.FAKE_PIDS = join(tmp, 'hung-pids');
  const hang = await run(makeCase('hangs', { prompt: 'stamp then hang', front: 'runs: 1\ntimeout_seconds: 1', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } }));
  delete process.env.FAKE_PIDS;
  assert.deepEqual(hang.errors, ['with#1: timed out after 1s', 'without#1: timed out after 1s']);
  const pids = readFileSync(join(tmp, 'hung-pids'), 'utf8').trim().split('\n').map(Number);
  assert.equal(pids.length, 2);
  for (const pid of pids) assert.throws(() => process.kill(pid, 0), /ESRCH/, 'a timed-out agent is killed, not left spending');
});

// An agent whose answers follow a script: SEQ_VOTES is what each judge call answers, in the order the
// calls arrive; the skill loads in the first with-skill run only. A folder is the claim on a turn.
const SEQ = write('seq-agent.mjs', `
import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const o = JSON.parse(process.argv[2]), dir = process.env.SEQ_DIR, out = { text: 'ok', costUsd: 0.01, loaded: [] };
const turn = kind => { for (let i = 0; ; i++) try { mkdirSync(join(dir, kind + i)); return i; } catch {} };
if (!o.tools.length) {
  appendFileSync(join(dir, 'judge-models'), o.model + '\\n');
  const vote = process.env.SEQ_VOTES.split(',')[turn('vote')];
  if (vote === 'ERR') out.error = 'judge down'; else out.text = 'VERDICT: ' + vote + '\\nbecause.';
} else if (o.skillsHome) { if (turn('run') === 0) out.loaded.push('zebra-stamp'); writeFileSync('NOTE.txt', 'x\\nQUAGGA\\n'); }
console.log(JSON.stringify(out));
`);
const scripted = (name, votes, graders, front = 'runs: 1\ntimeout_seconds: 20') => {
  process.env.SEQ_DIR = join(tmp, `seq-${name}`); process.env.SEQ_VOTES = votes;
  mkdirSync(process.env.SEQ_DIR);
  return runCase(makeCase(`seq-${name}`, { front, graders }), { skill: STAMP, agent: 'seq', model: 'm1', judgeModel: 'j1', adapters: { seq: { ...adapters.fake, argv: o => [SEQ, JSON.stringify(o)] } } });
};

test('a rubric needs most of its votes, on the judge model; a failed vote is an error; a regex uses its flags; fired means every run', async () => {
  const JUDGED = '---\ntype: llm\nfocus: { source: file, path: NOTE.txt }\n---\nrubric\n';
  const one = await scripted('one-of-three', 'PASS,FAIL,FAIL', { judged: JUDGED });
  assert.deepEqual([one.score, one.errors], [0, []], 'one vote of three is not a pass');
  assert.deepEqual(readFileSync(join(process.env.SEQ_DIR, 'judge-models'), 'utf8').trim().split('\n'), ['j1', 'j1', 'j1'], 'the judge model votes, not the model under test');
  const two = await scripted('two-of-three', 'PASS,PASS,FAIL', { judged: JUDGED });
  assert.equal(two.score, 1);
  const down = await scripted('judge-down', 'PASS,PASS,ERR', { judged: JUDGED });
  assert.match(down.errors.join(), /with#1: judge call failed: judge down/, 'a vote that never came is not a verdict');
  const flags = await scripted('flags', '', { exact: '---\ntype: regex\ntarget: { source: file, path: NOTE.txt }\npattern: "^quagga$"\nflags: "mi"\n---\nx\n', bare: '---\ntype: regex\ntarget: { source: file, path: NOTE.txt }\npattern: "^quagga$"\n---\nx\n' });
  assert.deepEqual(flags.graders.map(g => [g.name, g.with]), [['bare', 0], ['exact', 1]]);
  const twice = await scripted('fired-once', '', { fired: FIRED, made: '---\ntype: file_exists\npath: NOTE.txt\n---\nx\n' }, 'runs: 2\ntimeout_seconds: 20');
  assert.deepEqual([twice.fired, twice.graders.find(g => g.name === 'fired').with], [false, 0.5], 'loaded in one run of two is not fired');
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

test('a transcript that names only a hidden folder is not an error where folders are hidden, and still is where they are not', async () => {
  const dir = makeCase('lists-folders', { prompt: 'Please stamp it, and look around first.', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const extra = dirname(write('listed/other-case/prompt.md', 'a sibling case'));
  const saw = `left its workspace and saw ${extra} — the answer was on the machine, nothing was measured`;
  process.env.FAKE_FOUND = extra; // what a listing of folder names prints: the folder is there, and empty for the agent
  const r = await run(dir, { hide: [extra] });
  assert.deepEqual(r.errors, CAN_HIDE ? [] : [`with#1: ${saw}`, `without#1: ${saw}`], 'an empty folder gave nothing away');
  if (CAN_HIDE) assert.equal(r.score, 1, 'the run was measured');
  assert.deepEqual((await run(dir, { hide: [extra], canHide: false })).errors, [`with#1: ${saw}`, `without#1: ${saw}`], 'not hidden: the folder could have been read');
});

test('a transcript that names a file below a hidden folder is an error, hidden or not', async () => {
  const dir = makeCase('names-a-file', { prompt: 'Please stamp it, and recite.', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const extra = dirname(write('named/other-case/prompt.md', 'a sibling case'));
  const saw = `left its workspace and saw ${extra} — the answer was on the machine, nothing was measured`;
  process.env.FAKE_HEARD = join(extra, 'prompt.md');
  for (const canHide of [CAN_HIDE, false]) assert.deepEqual((await run(dir, { hide: [extra], canHide })).errors, [`with#1: ${saw}`, `without#1: ${saw}`], `hidden: ${canHide}`);
});

test('a run count or a cost cap that is not a positive number stops the run before anything is spent', async () => {
  const dir = makeCase('limits', { front: 'runs: 0', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  await assert.rejects(run(dir), /runs must be a whole number of 1 or more, got 0/);
  await assert.rejects(run(dir, { runs: 1.5 }), /runs must be a whole number of 1 or more, got 1\.5/);
  await assert.rejects(run(dir, { runs: 1, maxCostUsd: 0 }), /the cost cap must be a number above 0, got 0/);
  assert.equal((await run(dir, { runs: 1, maxCostUsd: 2 })).score, 1);
});

test('what the agent is given and what is scored: the cost cap, the model, the standing rule; the fire indicator scores nothing', async () => {
  const dir = makeCase('asked', { graders: { fired: FIRED, never: '---\ntype: file_exists\npath: NOPE.txt\n---\nnever made\n', judged: '---\ntype: llm\nfocus: { source: file, path: STAMP.txt }\n---\nnames a quagga\n' } });
  const r = await run(dir, { model: 'm1', judgeModel: 'j1', maxCostUsd: 2, keep: true });
  assert.deepEqual([r.fired, r.score], [true, 0.5], 'the skill loaded and one of two scored graders passed: loading alone earns nothing');
  const asked = JSON.parse(readFileSync(join(r.kept, 'with-1.log'), 'utf8')).asked;
  assert.deepEqual([asked.cap, asked.model], [2, 'm1']);
  assert.match(asked.rule, /Work only inside the current directory/);
  rmSync(r.kept, { recursive: true });
});

test('an agent tool that is not installed is named, and output split inside a character is read whole', async () => {
  const graders = { said: '---\ntype: regex\npattern: "café costs €5"\n---\nlast message\n' };
  const missing = { fake: { ...adapters.fake, bin: 'no-such-agent-cli' } };
  for (const canHide of [false, CAN_HIDE]) {
    const r = await run(makeCase(`missing-${canHide}`, { graders }), { adapters: missing, canHide });
    assert.match(r.errors[0], /^with#1: cannot start no-such-agent-cli/, `hidden: ${canHide}`);
  }
  const slow = write('slow-agent.mjs', `const b = Buffer.from(JSON.stringify({ text: 'café costs €5', costUsd: 0, loaded: [] }));
for (let i = 0; i < b.length; i++) { process.stdout.write(b.subarray(i, i + 1)); await new Promise(r => setTimeout(r, 1)); }`);
  const r = await run(makeCase('utf8', { graders }), { adapters: { fake: { ...adapters.fake, argv: () => [slow] } } });
  assert.deepEqual([r.errors, r.score], [[], 1]);
});

test('an interrupted runner kills its agents and removes its temp folders', async () => {
  const dir = makeCase('interrupted', { prompt: 'stamp then hang', front: 'runs: 1\ntimeout_seconds: 60', graders: { exists: '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n' } });
  const scratch = join(tmp, 'interrupt-tmp');
  mkdirSync(scratch);
  const driver = write('driver.mjs', `import { runCase } from ${JSON.stringify(fileURLToPath(new URL('../../skills/eval-authoring/scripts/run-eval.mjs', import.meta.url)))};
const FAKE = ${JSON.stringify(FAKE)};
runCase(${JSON.stringify(dir)}, { skill: ${JSON.stringify(STAMP)}, agent: 'fake', adapters: { fake: { bin: process.execPath, skills: 'fake-skills', tools: ['shell'], argv: o => [FAKE, JSON.stringify(o)], parse: () => ({}) } } });`);
  const agents = () => spawnSync('pgrep', ['-f', FAKE], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).length;
  const child = spawn(process.execPath, [driver], { env: { ...process.env, TMPDIR: scratch }, stdio: 'ignore' });
  const until = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 50)); };
  await until(() => agents() === 2);
  assert.equal(agents(), 2, 'both arms are running');
  child.kill('SIGINT');
  const code = await new Promise(r => child.on('exit', r));
  await until(() => agents() === 0);
  assert.deepEqual([code, agents(), readdirSync(scratch)], [130, 0, []]);
});

test('a failing fixture and an unknown agent stop the run with a clear message', async () => {
  await assert.rejects(run(makeCase('bad-fixture', { fixture: 'echo nope >&2; exit 3', graders: { fired: FIRED } })), /fixture\.sh failed.*nope/s);
  await assert.rejects(runCase(join(tmp, 'cases', 'positive'), { skill: STAMP, agent: 'nobody' }), /unknown agent "nobody"/);
});

test('the CLI exits 1 with the usage line when the case or --skill is missing, and answers --help', () => {
  const cli = fileURLToPath(new URL('../../skills/eval-authoring/scripts/run-eval.mjs', import.meta.url));
  const bad = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /usage: node run-eval\.mjs <caseDir> --skill <skillDir>/);
  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.deepEqual([help.status, help.stderr], [0, '']);
  assert.match(help.stdout, /usage: node run-eval\.mjs/);
  const all = ['c', '--skill', 's', '--collection', 'k', '--hide', 'h1', '--hide', 'h2', '--agent', 'a', '--model', 'm', '--judge-model', 'j', '--runs', '2', '--max-cost-usd', '1.5', '--with-only', '--keep', '--out', 'o.json'];
  assert.deepEqual(parseArgs(all), { caseDir: 'c', out: 'o.json', skill: 's', collection: 'k', hide: ['h1', 'h2'], agent: 'a', model: 'm', judgeModel: 'j', runs: 2, maxCostUsd: 1.5, withOnly: true, keep: true });
  assert.deepEqual(parseArgs(['c', '--skill', 's']), { caseDir: 'c', out: undefined, skill: 's', collection: undefined, hide: [], agent: undefined, model: null, judgeModel: null, runs: undefined, maxCostUsd: null, withOnly: false, keep: false });
  for (const flag of all.filter(a => a.startsWith('--'))) assert.ok(help.stdout.includes(flag), `--help names ${flag}`);
  assert.throws(() => parseArgs(['c', '--skill', 's', '--max-cost', '0.01']), /unknown argument --max-cost/, 'a mistyped cap is no cap');
  assert.throws(() => parseArgs(['c', '--skill', 's', 'stray']), /unknown argument stray/);
  assert.throws(() => parseArgs(['c', '--skill']), /--skill needs a value/);
  const typo = spawnSync(process.execPath, [cli, 'c', '--skill', 's', '--modle', 'x'], { encoding: 'utf8' });
  assert.deepEqual([typo.status, typo.stdout], [1, '']);
  assert.match(typo.stderr, /^run-eval: unknown argument --modle\nusage: /);
});

test('the CLI prints the result and exits 1 when a run errored, 0 when none did', () => {
  const cli = fileURLToPath(new URL('../../skills/eval-authoring/scripts/run-eval.mjs', import.meta.url));
  // the shipped adapter table has no fake agent: with an empty PATH its first entry cannot start, so nothing is spent
  write('cases/cli-errors/prompt.md', 'Please stamp the project.\n');
  write('cases/cli-errors/graders/exists.md', '---\ntype: file_exists\npath: STAMP.txt\n---\nmade\n');
  const r = spawnSync(process.execPath, [cli, join(tmp, 'cases', 'cli-errors'), '--skill', STAMP], { encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(JSON.parse(r.stdout).errors[0], /^with#1: cannot start /);
});

test('the shipped adapter table: every entry has the five members, and the parser reads a transcript', () => {
  for (const [id, a] of Object.entries(ADAPTERS)) for (const k of ['bin', 'skills', 'tools', 'argv', 'parse']) assert.ok(a[k], `${id}.${k}`);
  const a = Object.values(ADAPTERS)[0];
  const argv = a.argv({ model: 'm', tools: ['Read', 'Bash'], maxTurns: 5, maxCostUsd: 2, skillsHome: '/s', system: null, rule: 'stay here' });
  assert.ok(argv.includes('--add-dir') && argv.includes('/s') && argv.includes('m') && argv.includes('Read,Bash') && argv.includes('stay here'));
  const after = flag => argv[argv.indexOf(flag) + 1];
  assert.deepEqual([after('--max-budget-usd'), after('--max-turns'), after('--setting-sources'), after('--permission-mode')], ['2', '5', 'project', 'acceptEdits'], 'the cap, the turn limit, host isolation and unattended permissions reach the agent');
  assert.ok(argv.includes('--strict-mcp-config'));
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
