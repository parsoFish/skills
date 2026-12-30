import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, args, when) => execFileSync('git', args, { cwd, stdio: 'pipe', env: when ? { ...ENV, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : ENV });
const BACKTEST = join(HERE, 'backtest.py');

/** 30 pages; in the last year only the ten long ones are corrected. */
function repo(t) {
  const d = mkdtempSync(join(tmpdir(), 'kbbt-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, 'docs')); git(d, ['init', '-q', '-b', 'main']);
  const page = (i, extra) => writeFileSync(join(d, `docs/p${i}.md`), `# Page ${i}\n${'word '.repeat(i < 10 ? 900 : 20 + i)}${extra}\n`);
  for (let i = 0; i < 30; i++) page(i, 'v1');
  git(d, ['add', '.']); git(d, ['commit', '-qm', 'start'], '2023-01-01T00:00:00Z');
  for (let i = 0; i < 10; i++) { page(i, 'v2'); git(d, ['commit', '-qam', `docs: fix wrong value ${i}`], `2024-0${1 + (i % 6)}-0${1 + (i % 9)}T00:00:00Z`); }
  page(29, 'v3'); git(d, ['commit', '-qam', 'update'], '2024-08-01T00:00:00Z');
  return d;
}

test('the ranking finds the pages that were later corrected, using only the past', t => {
  const r = spawnSync('python3', [BACKTEST, repo(t), '--docs', 'docs/', '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { summary, detail } = JSON.parse(r.stdout);
  assert.equal(detail[0].corrected, 10);
  assert.ok(summary['this ranking'].auc > 0.9);
  assert.equal(summary['longest first'].found_in_top_20pct, 0.6);
});

test('too little history is said plainly', t => {
  const d = mkdtempSync(join(tmpdir(), 'kbbt-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const r = spawnSync('python3', [BACKTEST, d], { encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /Not a git repository/);
});
