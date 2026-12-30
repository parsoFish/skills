import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const KB = join(dirname(fileURLToPath(import.meta.url)), 'kb.py');
const PAGE = '---\ntitle: Limits\nowner: ops\ntags:\n  - a\n---\n# Limits\n\nSixty a minute. See [setup](../setup.md) and [web](https://x.org).\n';

function setup(t) {
  const d = mkdtempSync(join(tmpdir(), 'kbv-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const run = (...a) => { const r = spawnSync('python3', [KB, ...a], { cwd: d, env: { ...process.env, KB_HOME: join(d, 'home') }, encoding: 'utf8' }); assert.doesNotMatch(r.stderr, /Traceback/); return r; };
  const json = (...a) => JSON.parse(run(...a, '--json').stdout);
  const orig = join(d, 'w/docs/limits.md'), copy = join(d, 'home/notes/limits.md');
  mkdirSync(dirname(orig), { recursive: true }); writeFileSync(orig, PAGE); writeFileSync(join(d, 'w/setup.md'), '# Setup\n\nInstall.');
  run('init', join(d, 'home'), '--no-default'); run('link', join(d, 'w'));
  return { d, run, json, orig, copy };
}

test('a page goes from linked to copied to managed, and the original is never edited', t => {
  const k = setup(t);
  assert.equal(k.run('move', 'w:docs/limits.md').status, 0);
  assert.match(readFileSync(k.copy, 'utf8'), /origin: w:docs\/limits\.md[\s\S]*owner: ops\ntags:\n {2}- a[\s\S]*setup \(`w:setup\.md`\) and \[web\]\(https:\/\/x\.org\)/);
  const found = k.json('find', 'sixty minute'); assert.deepEqual(found.map(r => [r.id, r.trust]), [['home:notes/limits.md', 'COPY']]);
  assert.match(k.run('take-over', 'limits.md').stdout, /has not been touched/);
  assert.equal(readFileSync(k.orig, 'utf8'), PAGE);
  assert.deepEqual([k.json('moves').moved[0].state, k.json('moves').progress.w], ['original not replaced yet', { pages: 2, copied: 0, managed: 1 }]);
  writeFileSync(k.orig, '# Limits\n\nMoved to `notes/limits.md`.\n');
  assert.equal(k.json('moves').moved[0].state, 'done');
});

test('drift is reported, both versions are shown, and nothing newer is lost', t => {
  const k = setup(t); k.run('move', 'w:docs/limits.md'); appendFileSync(k.orig, '\nNow ninety.\n');
  const r = k.json('find', 'sixty minute'); assert.equal(r.length, 2); assert.equal(r.find(x => x.id.startsWith('home')).trust, 'CHANGED');
  assert.notEqual(k.run('take-over', 'limits.md').status, 0, 'would lose the newer original');
  assert.equal(k.run('move', 'w:docs/limits.md', '--refresh').status, 0); assert.match(readFileSync(k.copy, 'utf8'), /ninety/);
  appendFileSync(k.copy, '\nMy own words.\n'); appendFileSync(k.orig, '\nMore.\n');
  assert.match(k.run('move', 'w:docs/limits.md', '--refresh').stderr, /would lose that/); assert.match(readFileSync(k.copy, 'utf8'), /My own words/);
});

test('secrets, unsafe names and clashes are refused', t => {
  const k = setup(t); writeFileSync(join(k.d, 'w/keys.md'), '# Keys\n\npassword = hunter2hunter2\n');
  assert.match(k.run('move', 'w:keys.md').stderr, /password or key/);
  assert.notEqual(k.run('move', 'w:setup.md', '--to', '../../x.md').status, 0);
  writeFileSync(k.copy, '# Mine\n'); assert.equal(k.run('move', 'w:docs/limits.md').status, 0); assert.equal(readFileSync(k.copy, 'utf8'), '# Mine\n');
});
