import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project } from './helpers.mjs';
import { walkFiles, isTestPath } from '../../skills/architecture/scripts/lib/walk.mjs';

test('walkFiles returns sorted relative paths and skips dependency, build and hidden directories at any depth', t => {
  const root = project(t, { 'src/b.ts': '', 'src/a.ts': '', 'node_modules/p/index.js': '', 'packages/x/node_modules/n/i.js': '', 'dist/a.js': '', '.terraform/modules/m/main.tf': '', '.github/x.js': '' });
  assert.deepEqual(walkFiles(root), ['src/a.ts', 'src/b.ts']);
});

test('walkFiles filters by extension', t => {
  const root = project(t, { 'src/a.ts': '', 'src/b.md': '', 'src/c.tsx': '' });
  assert.deepEqual(walkFiles(root, ['.ts', '.tsx']), ['src/a.ts', 'src/c.tsx']);
});

test('walkFiles on a missing root is empty, not an error', () => {
  assert.deepEqual(walkFiles('/nonexistent/arch-walk'), []);
});

test('isTestPath recognises test directories and test file suffixes only', () => {
  for (const p of ['src/a.test.ts', 'src/a.spec.jsx', 'tests/a.js', 'src/__tests__/a.ts', 'pkg/test/x.mjs', 'src/fixtures/x.js']) assert.equal(isTestPath(p), true, p);
  for (const p of ['src/a.ts', 'src/testing.ts', 'src/contest/a.ts', 'src/latest.js']) assert.equal(isTestPath(p), false, p);
});
