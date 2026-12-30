import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, args, when) => execFileSync('git', args, { cwd, stdio: 'pipe', env: when ? { ...ENV, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : ENV });
const KB = join(HERE, 'kb.py');

/** A home linked to one workspace whose code the notes quote. */
function setup(t) {
  const d = mkdtempSync(join(tmpdir(), 'kb-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const env = { ...ENV, HOME: d, XDG_CONFIG_HOME: join(d, 'cfg') }; delete env.KB_HOME;
  const run = (...args) => { const r = spawnSync('python3', [KB, ...args], { cwd: d, env, encoding: 'utf8' }); assert.doesNotMatch(r.stderr, /Traceback/); return r; };
  const json = (...args) => { const r = run(...args, '--json'); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  const w = join(d, 'code', 'worker'); mkdirSync(join(w, 'src'), { recursive: true });
  writeFileSync(join(w, 'README.md'), '# Worker\n\nBuilds widgets nightly.');
  writeFileSync(join(w, 'src/a.py'), 'LIMIT = 60\nDELAY = 0\nNAME = "nightly worker"\n');
  git(w, ['init', '-q']); git(w, ['add', '.']); git(w, ['commit', '-qm', 'x']);
  assert.equal(run('init', join(d, 'home')).status, 0); assert.equal(run('link', w).status, 0);
  return { d, w, env, run, json, note: s => writeFileSync(join(d, 'home/notes/limits.md'), s) };
}

test('evidence is checked on whole tokens, and a changed fact shows its new value', t => {
  const k = setup(t);
  k.note('# Limits\nSixty.[^1]\nNone.[^2]\nWeb.[^3]\nOut.[^4]\n\n[^1]: worker:src/a.py "LIMIT = 60"\n[^2]: worker:src/a.py "DELAY = 0"\n[^3]: https://example.com\n[^4]: worker:../../cfg/x "outside text"\n');
  assert.deepEqual(k.json('verify').map(r => r.status), ['backed', 'backed', 'external', 'gone']);
  writeFileSync(join(k.w, 'src/a.py'), 'LIMIT = 600\nDELAY = 0.5\n');
  const [a, b] = k.json('verify');
  assert.deepEqual([a.status, b.status], ['changed', 'changed']); assert.match(a.detail, /LIMIT = 600/);
  assert.equal(k.json('find', 'limits')[0].trust, 'CHANGED');
  assert.match(k.run('brief').stdout, /no longer match/);
});

test('evidence that moved to another file is reported as moved', t => {
  const k = setup(t); k.note('# L\nName.[^1]\n\n[^1]: worker:src/a.py "NAME = "nightly worker""\n');
  renameSync(join(k.w, 'src/a.py'), join(k.w, 'src/b.py'));
  const [r] = k.json('verify'); assert.equal(r.status, 'moved'); assert.match(r.detail, /src\/b\.py/);
});

test('a moved file is found by its name when a lockfile repeats the same words', t => {
  const k = setup(t); k.note('# L\nName.[^1]\n\n[^1]: worker:src/a.py "NAME = "nightly worker""\n');
  mkdirSync(join(k.w, 'app')); renameSync(join(k.w, 'src/a.py'), join(k.w, 'app/a.py'));
  writeFileSync(join(k.w, 'lock.txt'), 'NAME = "nightly worker"\n');
  const [r] = k.json('verify'); assert.equal(r.status, 'moved'); assert.match(r.detail, /app\/a\.py/);
});

test('a capture is searchable at once and leaves search when done', t => {
  const k = setup(t); k.run('add', 'Widgets need a retry budget', '--source', 'chat "x"');
  assert.equal(k.json('find', 'retry budget')[0].trust, 'UNSORTED');
  const [f] = readdirSync(join(k.d, 'home/inbox')); assert.equal(k.run('done', f).status, 0);
  assert.match(k.run('find', 'retry budget').stdout, /Nothing matched/);
  assert.ok(existsSync(join(k.d, 'home/done', f)));
  assert.notEqual(k.run('done', 'inbox/../README.md').status, 0);
});

test('text that looks like a password is not saved', t => {
  const k = setup(t); assert.notEqual(k.run('add', 'password: hunter2hunter2').status, 0);
  assert.deepEqual(readdirSync(join(k.d, 'home/inbox')), []);
});

test('linked workspaces refresh by themselves, stay untouched, and can be unlinked', t => {
  const k = setup(t); writeFileSync(join(k.w, 'new.md'), '# Zeppelin plan');
  assert.match(k.run('find', 'zeppelin').stdout, /Zeppelin/); assert.ok(!existsSync(join(k.w, '.kbmap')));
  k.run('unlink', 'worker'); assert.match(k.run('find', 'zeppelin').stdout, /Nothing matched/);
});

test('your own note leads when it covers the question', t => {
  const k = setup(t); writeFileSync(join(k.w, 'g.md'), '# Crawl limits\n' + 'crawl limits crawl limits\n'.repeat(30));
  k.note('# Crawl\nMy crawl rule for limits is four.');
  assert.match(k.json('find', 'what crawl limits')[0].id, /^home:/);
});

test('upkeep commands and the browse page work across the home', t => {
  const k = setup(t); assert.match(k.run('queue').stdout, /worker:README\.md/);
  assert.equal(k.run('review', 'worker:README.md', '--verdict', 'correct').status, 0);
  assert.equal(k.run('page').status, 0); assert.match(readFileSync(join(k.d, 'home/.kbmap/report.html'), 'utf8'), /Worker/);
});

test('the session hook stays silent with no home, and linking a parent folder is refused', t => {
  const k = setup(t); assert.notEqual(k.run('link', k.d).status, 0);
  k.env.XDG_CONFIG_HOME = '/nonexistent'; const r = k.run('brief', '--hook'); assert.deepEqual([r.status, r.stdout], [0, '']);
});
