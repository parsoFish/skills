import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project } from './helpers.mjs';
import { extractDeps, packagesOf, declaredNames } from '../../skills/architecture/scripts/lib/deps.mjs';

test('a dependency lists where it is imported; one imported nowhere lists nothing', t => {
  const root = project(t, {
    'package.json': JSON.stringify({ name: 'app', dependencies: { zod: '^3.0.0', leftpad: '^1.0.0' }, devDependencies: { vitest: '^1' } }),
    'src/index.ts': "import { z } from 'zod'\n",
  });
  assert.deepEqual(extractDeps(root), [
    { name: 'leftpad', version: '^1.0.0', declaredBy: ['app'], importedBy: [] },
    { name: 'zod', version: '^3.0.0', declaredBy: ['app'], importedBy: ['src/index.ts'] },
  ]);
});

test('packagesOf finds every package.json below the root, however the workspace is declared, and skips dependency and test directories', t => {
  const root = project(t, {
    'package.json': JSON.stringify({ name: 'root' }),
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
    'packages/b/package.json': JSON.stringify({ name: '@x/b' }),
    'packages/a/package.json': JSON.stringify({ name: '@x/a' }),
    'tools/cli/package.json': JSON.stringify({}),
    'packages/empty/readme.md': '',
    'node_modules/dep/package.json': JSON.stringify({ name: 'dep' }),
    'tests/fixtures/app/package.json': JSON.stringify({ name: 'fixture' }),
  });
  assert.deepEqual(packagesOf(root), [{ name: '@x/a', dir: 'packages/a' }, { name: '@x/b', dir: 'packages/b' }, { name: 'tools/cli', dir: 'tools/cli' }]);
  assert.deepEqual(packagesOf(project(t, { 'package.json': '{}' })), []);
});

test('the ledger covers every package: a shared dependency names each declarer and each version, and a package of the repository is not a row', t => {
  const root = project(t, {
    'package.json': JSON.stringify({ name: 'root', dependencies: { shared: '^1.0.0', zod: '3' } }),
    'packages/flows/package.json': JSON.stringify({ name: '@x/flows', dependencies: { shared: '^2.0.0', zod: '3', only: '2', '@x/b': 'workspace:*' } }),
    'packages/flows/src/a.ts': "require('shared')\n",
    'packages/b/package.json': JSON.stringify({ name: '@x/b' }),
  });
  assert.deepEqual(extractDeps(root), [
    { name: 'only', version: '2', declaredBy: ['@x/flows'], importedBy: [] },
    { name: 'shared', version: '^2.0.0, ^1.0.0', declaredBy: ['@x/flows', 'root'], importedBy: ['packages/flows/src/a.ts'] },
    { name: 'zod', version: '3', declaredBy: ['@x/flows', 'root'], importedBy: [] },
  ]);
});

test('packages without a root package.json still give a ledger; no package.json at all gives none', t => {
  const root = project(t, { 'backend/package.json': JSON.stringify({ name: 'backend', dependencies: { pg: '8' } }), 'backend/src/db.js': "import pg from 'pg';" });
  assert.deepEqual(extractDeps(root), [{ name: 'pg', version: '8', declaredBy: ['backend'], importedBy: ['backend/src/db.js'] }]);
  assert.equal(extractDeps(project(t, { 'main.py': '' })), null);
});

test('a subpath, side-effect or dynamic import counts, and so does a script that names the package; a longer package name and a test file do not', t => {
  const root = project(t, {
    'package.json': JSON.stringify({ scripts: { start: 'node -r dotenv/config server.js', build: 'next build && node-gyp rebuild' }, dependencies: { react: '18', 'x-css': '1', lazy: '1', mocked: '1', dotenv: '1', next: '1', 'node-gyp': '1', gyp: '1' } }),
    'src/a.jsx': "import { render } from 'react-dom';\nimport 'x-css/reset.css';\nconst l = import('lazy');\n// import pad from 'gyp';\n",
    'src/b.jsx': "import { jsx } from 'react/jsx-runtime';",
    'src/a.test.jsx': "import m from 'mocked';",
  });
  const by = Object.fromEntries(extractDeps(root).map(d => [d.name, d.importedBy]));
  assert.deepEqual(by, { react: ['src/b.jsx'], 'x-css': ['src/a.jsx'], lazy: ['src/a.jsx'], mocked: [], dotenv: ['package.json scripts'], next: ['package.json scripts'], 'node-gyp': ['package.json scripts'], gyp: [] });
});

test('declaredNames holds every package any package.json declares, in any dependency field', t => {
  const root = project(t, {
    'package.json': JSON.stringify({ dependencies: { a: '1' }, devDependencies: { b: '1' } }),
    'packages/p/package.json': JSON.stringify({ peerDependencies: { c: '1' }, optionalDependencies: { d: '1' } }),
  });
  assert.deepEqual([...declaredNames(root)].sort(), ['a', 'b', 'c', 'd']);
});
