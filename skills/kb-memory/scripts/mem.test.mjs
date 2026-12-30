import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MEM = join(dirname(fileURLToPath(import.meta.url)), 'mem.py');
function setup(t) {
  const d = mkdtempSync(join(tmpdir(), 'mem-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const run = (...a) => { const r = spawnSync('python3', [MEM, ...a], { cwd: d, env: { ...process.env, HOME: d, XDG_CONFIG_HOME: join(d, 'cfg'), KB_HOME: join(d, 'm') }, encoding: 'utf8' }); assert.doesNotMatch(r.stderr, /Traceback/); return r; };
  assert.equal(run('init', join(d, 'm')).status, 0); return { d, run };
}

test('a proposal waits for a person, then becomes a page or is set aside', t => {
  const k = setup(t); k.run('propose', 'Kiln limit', 'Never above 900.', '--by', 'agent'); k.run('propose', 'Moon', 'The moon is cheese.');
  const [a, b] = JSON.parse(k.run('waiting', '--json').stdout); assert.deepEqual([a.title, a.by], ['Kiln limit', 'agent']);
  assert.match(k.run('accept', a.id, '--by', 'owner').stdout, /notes\/kiln-limit\.md/); assert.match(k.run('reject', b.id, '--why', 'no').stdout, /done\//);
  assert.match(readFileSync(join(k.d, 'm/notes/kiln-limit.md'), 'utf8'), /accepted_by: owner/); assert.deepEqual(readdirSync(join(k.d, 'm/inbox')), []);
});

test('evidence that does not hold stops an acceptance, and check can fail a build', t => {
  const k = setup(t); writeFileSync(join(k.d, 'm/sources/s.txt'), 'The limit is 60.');
  k.run('propose', 'Limit', 'Ninety.[^1]\n\n[^1]: sources/s.txt "The limit is 90"'); const [p] = JSON.parse(k.run('waiting', '--json').stdout);
  const r = k.run('accept', p.id); assert.notEqual(r.status, 0); assert.match(r.stderr, /now reads: The limit is 60/);
  assert.equal(k.run('accept', p.id, '--anyway').status, 0); assert.equal(k.run('check', '--strict').status, 1);
});

test('a prepared pack comes in whole or not at all, and twice is harmless', t => {
  const k = setup(t); const p = join(k.d, 'pack'); mkdirSync(join(p, 'notes'), { recursive: true }); mkdirSync(join(p, 'sources'));
  writeFileSync(join(p, 'sources/s.txt'), 'It is 60.'); writeFileSync(join(p, 'notes/a.md'), '# A\n\nSixty.[^1]\n\n[^1]: sources/s.txt "It is 60."\n'); writeFileSync(join(p, 'notes/b.md'), '# B\n\npassword: hunter2hunter2\n');
  assert.notEqual(k.run('import', p).status, 0); assert.equal(existsSync(join(k.d, 'm/notes/a.md')), false);
  writeFileSync(join(p, 'notes/b.md'), '# B\n'); assert.match(k.run('import', p).stdout, /Brought in 3/); assert.match(k.run('import', p).stdout, /3 already there/);
  assert.match(k.run('check').stdout, /1 facts with evidence, 0 need/);
});

test('it will not listen beyond this computer without a private token', t => {
  const k = setup(t); assert.match(k.run('serve', '--port', '1', '--host', '0.0.0.0').stderr, /token/);
  writeFileSync(join(k.d, 'tok'), 'x'.repeat(40), { mode: 0o644 }); if (process.platform !== 'win32') assert.match(k.run('serve', '--port', '1', '--token-file', join(k.d, 'tok')).stderr, /chmod 600/);
});
