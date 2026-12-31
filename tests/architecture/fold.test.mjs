import { test } from 'node:test';
import assert from 'node:assert/strict';
import { componentOf, fold } from '../../skills/architecture/scripts/lib/fold.mjs';

test('componentOf is the directory under a source container, else the top-level directory', () => {
  assert.equal(componentOf('src/cli/main.js'), 'src/cli');
  assert.equal(componentOf('apps/studio/src/app/page.tsx'), 'apps/studio');
  assert.equal(componentOf('packages/kernel/index.ts'), 'packages/kernel');
  assert.equal(componentOf('src/index.js'), 'src');
  assert.equal(componentOf('server/routes/a.js'), 'server');
  assert.equal(componentOf('index.js'), null);
});

const m = (file, ...imports) => ({ file, imports });

test('fold names a component by its directory name, counts files and cross-component imports, and leaves out self edges, test files and root files', () => {
  const g = fold([
    m('src/cli/main.js', 'src/core/run.js', 'src/web/server.js', 'src/cli/args.js'),
    m('src/cli/args.js'),
    m('src/core/run.js'),
    m('src/web/server.js', 'src/core/run.js'),
    m('src/web/routes.js', 'src/core/run.js'),
    m('src/web/server.test.js', 'src/cli/main.js'),
    m('tests/e2e.js', 'src/cli/main.js'),
    m('build.js', 'src/cli/main.js'),
  ]);
  assert.deepEqual(g.nodes, [{ id: 'cli', files: 2 }, { id: 'core', files: 1 }, { id: 'web', files: 2 }]);
  assert.deepEqual(g.edges, [{ from: 'web', to: 'core', count: 2 }, { from: 'cli', to: 'core', count: 1 }, { from: 'cli', to: 'web', count: 1 }]);
  assert.deepEqual(g.cycles, []);
  assert.deepEqual(g.unresolved, []);
});

test('two directories with the same name stay two components, named by their paths, and keep the edge between them', () => {
  const g = fold([m('apps/web/src/index.ts', 'packages/web/package.json'), m('packages/web/src/index.ts'), m('packages/ui/a.ts')]);
  assert.deepEqual(g.nodes, [{ id: 'apps/web', files: 1 }, { id: 'packages/web', files: 1 }, { id: 'ui', files: 1 }]);
  assert.deepEqual(g.edges, [{ from: 'apps/web', to: 'packages/web', count: 1 }]);
});

test('a directory that is only imported, with no source file of its own, is still a component', () => {
  const g = fold([m('apps/web/main.ts', 'packages/web/package.json', 'src/assets/logo.svg')]);
  assert.deepEqual(g.nodes, [{ id: 'apps/web', files: 1 }, { id: 'assets', files: 0 }, { id: 'packages/web', files: 0 }]);
  assert.deepEqual(g.edges, [{ from: 'apps/web', to: 'assets', count: 1 }, { from: 'apps/web', to: 'packages/web', count: 1 }]);
});

test('fold reports a two-way import as a cycle', () => {
  const g = fold([m('src/core/back.js', 'src/web/server.js'), m('src/web/server.js', 'src/core/run.js'), m('src/core/run.js')]);
  assert.deepEqual(g.cycles, [['core', 'web']]);
});

test('fold reports a cycle that runs through three components, and not the component that only feeds it', () => {
  const g = fold([m('src/a/x.js', 'src/b/x.js'), m('src/b/x.js', 'src/c/x.js'), m('src/c/x.js', 'src/a/x.js'), m('src/d/x.js', 'src/a/x.js')]);
  assert.deepEqual(g.cycles, [['a', 'b', 'c']]);
});

test('fold groups unresolved imports by package or alias root, with a count and the first file; a test file adds none', () => {
  const g = fold([
    { file: 'src/a/x.ts', imports: [], unresolved: ['@/core/run', './gone'] },
    { file: 'src/b/y.ts', imports: [], unresolved: ['@/web/server', '@scope/pkg/deep', 'virtual:routes'] },
    { file: 'src/b/y.test.ts', imports: [], unresolved: ['mocked'] },
  ]);
  assert.deepEqual(g.unresolved, [
    { specifier: './gone', count: 1, file: 'src/a/x.ts' },
    { specifier: '@', count: 2, file: 'src/a/x.ts' },
    { specifier: '@scope/pkg', count: 1, file: 'src/b/y.ts' },
    { specifier: 'virtual:routes', count: 1, file: 'src/b/y.ts' },
  ]);
});

test('fold is deterministic whatever the input order', () => {
  const mods = [m('src/b/x.js', 'src/a/x.js'), m('src/a/x.js'), m('src/c/x.js', 'src/a/x.js')];
  assert.deepEqual(fold(mods), fold([...mods].reverse()));
});
