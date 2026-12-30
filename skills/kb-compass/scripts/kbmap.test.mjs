import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, args, when) => execFileSync('git', args, { cwd, stdio: 'pipe', env: when ? { ...ENV, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : ENV });
const KBMAP = join(HERE, 'kbmap.py');
const run = (cwd, args) => spawnSync('python3', [KBMAP, ...args], { cwd, encoding: 'utf8' });
const json = (cwd, args) => { const r = run(cwd, [...args, '--json']); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };

/** A small repo: a doc with a dead link, one with its own review cycle, a runbook, and code that moved on. */
function repo(t) {
  const d = mkdtempSync(join(tmpdir(), 'kbmap-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, 'docs')); mkdirSync(join(d, 'src'));
  writeFileSync(join(d, 'src/app.py'), 'x=1');
  writeFileSync(join(d, 'docs/setup.md'), '# Setup guide\n\nInstall with `src/app.py`.\n\n## Tokens\nRotate the API token monthly.\nSee [missing](gone.md) and [ok](faq.md).\n');
  writeFileSync(join(d, 'docs/faq.md'), '---\ntitle: "FAQ <b>x</b>"\nreview_cycle_days: 30\n---\nSee [[setup]].');
  writeFileSync(join(d, 'docs/outage-runbook.md'), '# Outage runbook\nCall someone.');
  git(d, ['init', '-q', '-b', 'main']); git(d, ['add', '.']); git(d, ['commit', '-qm', 'a'], '2025-01-01T00:00:00Z');
  writeFileSync(join(d, 'src/app.py'), 'x=2'); git(d, ['commit', '-qam', 'b'], '2025-06-01T00:00:00Z');
  return d;
}

test('scan and queue report links, cycles and changed code, and leave documents alone', t => {
  const d = repo(t); json(d, ['scan', '.']);
  const q = Object.fromEntries(json(d, ['queue', '-n', '9']).map(r => [r.id.split(':')[1], r]));
  assert.deepEqual(q['docs/setup.md'].broken, ['gone.md']);
  assert.ok(q['docs/setup.md'].reasons.includes('1 file(s) it mentions changed since'));
  assert.equal(q['docs/faq.md'].cycle, 30);
  assert.equal(q['docs/outage-runbook.md'].group, 'Rare but critical');
  assert.equal(git(d, ['status', '--short', 'docs', 'src']).toString(), '');
});

test('find cites the section and line with a trust label', t => {
  const d = repo(t); json(d, ['scan', '.']);
  const [r] = json(d, ['find', 'how do I rotate "tokens"?']);
  assert.deepEqual([r.section, r.line, r.trust], ['Tokens', 5, 'CHECK']);
  assert.match(run(d, ['find', 'zebra']).stdout, /Nothing matched/);
});

test('a review survives a rescan', t => {
  const d = repo(t); json(d, ['scan', '.']);
  assert.equal(run(d, ['review', 'faq.md', '--verdict', 'correct']).status, 0);
  json(d, ['scan', '.']);
  assert.equal(json(d, ['queue', '-n', '9']).find(r => r.id.endsWith('faq.md')).overdue, false);
  assert.equal(json(d, ['stats']).reviews, 1);
});

test('check fails on a link the branch breaks and lists docs that mention changed code', t => {
  const d = repo(t); git(d, ['switch', '-qc', 'x']);
  writeFileSync(join(d, 'src/app.py'), 'x=3'); unlinkSync(join(d, 'docs/faq.md'));
  git(d, ['add', 'docs', 'src']); git(d, ['commit', '-qm', 'c']);
  const r = run(d, ['check', '--since', 'main']);
  assert.equal(r.status, 1); assert.match(r.stdout, /BROKEN.*faq\.md/); assert.match(r.stdout, /LOOK {3}docs\/setup\.md/);
});

test('an export and a repo share one index, and titles are escaped in the report', t => {
  const d = repo(t); const db = join(d, 'all', 'kb.db');
  writeFileSync(join(d, 'w.csv'), 'Title,Views,Incoming links,Last updated,Type,Versions,Body\n"Leave, paid","1,200",9,03/02/2026,Policy,12,"paid leave rules"\nOld,0,0,,Note,1,x\nOld,3,0,2026-01-01,Note,1,y\n<script>alert(1)</script>,5,1,2026-01-01,Note,2,z\n');
  json(d, ['import', 'w.csv', '--db', db, '--source', 'wiki']); json(d, ['scan', '.', '--db', db, '--source', 'repo']);
  assert.deepEqual(json(d, ['stats', '--db', db]).sources, { wiki: 4, repo: 3 });
  assert.equal(json(d, ['find', 'paid leave', '--db', db])[0].title, 'Leave, paid');
  assert.equal(run(d, ['report', '--db', db]).status, 0);
  assert.ok(!readFileSync(join(d, 'all/report.html'), 'utf8').includes('<script>'));
});

test('mistakes get a sentence, not a stack trace', t => {
  const d = repo(t);
  for (const args of [['queue'], ['import', 'none.csv'], ['check', '--since', 'nope']]) {
    const r = run(d, args); assert.notEqual(r.status, 0); assert.doesNotMatch(r.stderr, /Traceback/);
  }
});
