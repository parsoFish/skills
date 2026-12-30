import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

function setup(t, files) {
  const d = mkdtempSync(join(tmpdir(), 'kbi-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const env = { ...ENV, KB_HOME: join(d, 'home') };
  const run = (...a) => { const r = spawnSync('python3', [join(HERE, 'kb.py'), ...a], { cwd: d, env, encoding: 'utf8' }); assert.doesNotMatch(r.stderr, /Traceback/); return r; };
  const json = (...a) => { const r = run(...a, '--json'); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  for (const [p, s] of Object.entries(files)) { mkdirSync(dirname(join(d, 'w', p)), { recursive: true }); writeFileSync(join(d, 'w', p), s); }
  const git = (...a) => execFileSync('git', a, { cwd: join(d, 'w'), stdio: 'pipe', env });
  git('init', '-q'); git('add', '-f', '.'); git('commit', '-qm', 'raise the ceiling after the March outage');
  assert.equal(run('init', join(d, 'home'), '--no-default').status, 0); assert.equal(run('link', join(d, 'w')).status, 0);
  return { d, run, json, git };
}
const FILES = {
  'README.md': '# Thing\n\nHello.',
  'src/retry.ts': '// waits longer each time\nexport function retryDelay(n) {\n  return n * 15;\n}\n',
  'tests/retry.test.ts': "test('gives up after four attempts', () => {});\n",
  'config/app.yaml': 'ceiling: 60\napi_key: abcd1234efgh5678\n',
  'db/schema.sql': 'create table invoices (\n  id int\n);\n',
  'package.json': '{"dependencies": {"leftpad": "1.0.0"}}',
  '.github/workflows/ci.yml': 'on:\n  schedule: nightly\n',
  'calls/standup.vtt': 'WEBVTT\n\n1\n00:00 --> 00:01\nWe agreed on blue-green rollouts\n',
  'log.jsonl': '{"type":"user","message":{"role":"user","content":"why is the kiln slow"}}\nnot json\n{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"thermal throttling"}]}}\n',
  'nb.ipynb': '{"cells":[{"cell_type":"markdown","source":["Churn ","analysis"]}]}',
  '.env': 'MARKER_ENV=1', 'secrets/x.json': '{"MARKER_ENV": 1}',
};
const ALL = 'code,tests,config,schemas,dependencies,automation,conversations,notebooks,history';

test('nothing but documents is read until a module is switched on', t => {
  const k = setup(t, FILES);
  assert.deepEqual(k.json('find', 'retry delay'), []);
  const s = k.json('inputs').w;
  assert.deepEqual([s.code.found, s.tests.found, s.code.on], [1, 1, false]);
  assert.equal(s.config.found, 1, 'private files are not even counted');
});

test('each module finds its own kind of source and says how far to trust it', t => {
  const k = setup(t, FILES); k.run('inputs', '--workspace', 'w', '--on', ALL);
  const top = q => { const r = k.json('find', q).find(x => x.module); return r && [r.module, r.trust, r.id]; };
  assert.deepEqual(top('retry delay'), ['code', 'SOURCE', 'w:src/retry.ts']);
  assert.deepEqual(top('gives up attempts'), ['tests', 'SOURCE', 'w:tests/retry.test.ts']);
  assert.deepEqual(top('invoices table'), ['schemas', 'SOURCE', 'w:db/schema.sql']);
  assert.deepEqual(top('leftpad'), ['dependencies', 'SOURCE', 'w:package.json']);
  assert.deepEqual(top('nightly schedule'), ['automation', 'SOURCE', 'w:.github/workflows/ci.yml']);
  assert.deepEqual(top('blue green rollouts'), ['conversations', 'TALK', 'w:calls/standup.vtt']);
  assert.deepEqual(top('thermal throttling'), ['conversations', 'TALK', 'w:log.jsonl']);
  assert.deepEqual(top('churn analysis'), ['notebooks', 'RECORD', 'w:nb.ipynb']);
  assert.equal(top('march outage')[1], 'RECORD');
  assert.equal(top('MARKER_ENV'), undefined);
  assert.doesNotMatch(JSON.stringify(k.json('find', 'ceiling api key')), /abcd1234efgh/);
});

test('a changed source is read again, and switching off removes it', t => {
  const k = setup(t, FILES); k.run('inputs', '--workspace', 'w', '--on', 'code');
  writeFileSync(join(k.d, 'w/src/retry.ts'), 'export function giraffeCount() {}\n');
  assert.equal(k.json('find', 'giraffe count').length, 1);
  k.run('inputs', '--workspace', 'w', '--off', 'code');
  assert.deepEqual(k.json('find', 'giraffe count'), []);
  assert.notEqual(k.run('inputs', '--workspace', 'w', '--on', 'nonsense').status, 0);
});

test('an export dropped in feeds/ is searchable, and a broken one is reported', t => {
  const k = setup(t, FILES); mkdirSync(join(k.d, 'home/feeds'));
  writeFileSync(join(k.d, 'home/feeds/issues.json'), JSON.stringify([{ number: 7, title: 'Pump leaks', body: 'near the valve', state: 'OPEN' }]));
  writeFileSync(join(k.d, 'home/feeds/bad.json'), '{oops');
  assert.match(k.run('sync').stdout, /1 feeds.*bad\.json/);
  const [r] = k.json('find', 'pump valve'); assert.deepEqual([r.title, r.trust], ['#7 Pump leaks', 'RECORD']);
});

test('evidence can quote a commit, and show never prints private files or secrets', t => {
  const k = setup(t, FILES); const h = execFileSync('git', ['log', '-1', '--format=%h'], { cwd: join(k.d, 'w'), encoding: 'utf8' }).trim();
  writeFileSync(join(k.d, 'home/notes/why.md'), `# Why\nOutage.[^1]\n\n[^1]: w:commit/${h} "after the March outage"\n`);
  assert.equal(k.json('verify')[0].status, 'backed');
  assert.match(k.run('show', 'w:config/app.yaml').stdout, /ceiling: 60\n\[line hidden/);
  for (const id of ['w:.env', 'w:secrets/x.json', 'w:../home/notes/why.md', 'nope:x']) assert.notEqual(k.run('show', id).status, 0, id);
  assert.ok(existsSync(join(k.d, 'w/.env')));
});
