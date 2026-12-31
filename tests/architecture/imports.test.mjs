import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project } from './helpers.mjs';
import { specifiers, extractImports } from '../../skills/architecture/scripts/lib/imports.mjs';

const of = (found, file) => found.find(m => m.file === file);

test('specifiers finds static, re-exported, required, dynamic and side-effect imports', () => {
  assert.deepEqual(specifiers("import a from './a'; export { b } from './b'; const c = require('./c'); await import('./d'); import './side';\nexport * from './all';"), ['./a', './b', './c', './d', './side', './all']);
});

test('a type-only import or re-export is erased at build, so it is no import: one made of types and values still is', () => {
  assert.deepEqual(specifiers("import type { T } from \"./t\";\nexport type { U } from './u';\nimport type * as N from './n';\nimport type D from './d';"), []);
  assert.deepEqual(specifiers("import type from './default-named-type';\nimport { type T, run } from './mixed';\nconst type = 1; import x from './after';\nimport type { A } from './a'; import b from './b';"), ['./default-named-type', './mixed', './after', './b']);
});

test('specifiers ignores a word that merely ends in import or require, and a method named from', () => {
  assert.deepEqual(specifiers("reimport('./x'); myrequire('./y'); Array.from('./z'); const from = './w';"), []);
  assert.deepEqual(specifiers(`${' '.repeat(40)}reimport(${' '.repeat(33)}'./x'); require('./y');`), ['./y']);
});

test('an import inside a comment or a string literal is not an import; a string that looks like a comment hides nothing', () => {
  assert.deepEqual(specifiers("// import a from './a';\n/* import b from './b';\n   require('./c') */\nconst url = 'http://x/*'; import d from './d'; // import e from './e'\nconst glob = 'src/*'; /** doc */ import f from './f';"), ['./d', './f']);
  assert.deepEqual(specifiers("export const help = \"usage: import x from '../b/b.js'\";\nconst t = `import y from './y'`; import g from './g';"), ['./g']);
});

test('extractImports resolves relative imports to files: extension guessing, index files and the .js-for-.ts convention', t => {
  const root = project(t, {
    'src/cli/main.ts': "import { run } from '../core/run.js';\nimport express from 'express';\nimport { x } from '../web';\nconst y = require('../core/util');\nimport gone from './missing';\nimport fs from 'node:fs';\nimport path from 'path';\nimport ghost from 'ghost/sub';\n",
    'src/core/run.ts': 'export const run = 1;',
    'src/core/util.ts': 'export const u = 1;',
    'src/web/index.tsx': "import { run } from '../core/run';\nexport const x = run;",
    'src/web/App.vue': "<script>\nimport { u } from '../core/util';\n</script>\n",
    'README.md': "import nothing from './here'",
  });
  assert.deepEqual(extractImports(root, [], new Set(['express'])), [
    { file: 'src/cli/main.ts', imports: ['src/core/run.ts', 'src/core/util.ts', 'src/web/index.tsx'], unresolved: ['./missing', 'ghost/sub'] },
    { file: 'src/core/run.ts', imports: [], unresolved: [] },
    { file: 'src/core/util.ts', imports: [], unresolved: [] },
    { file: 'src/web/App.vue', imports: ['src/core/util.ts'], unresolved: [] },
    { file: 'src/web/index.tsx', imports: ['src/core/run.ts'], unresolved: [] },
  ]);
});

test('extractImports never resolves an import to a directory', t => {
  const root = project(t, { 'src/a/main.js': "import '../b';", 'src/b/other.js': '' });
  assert.deepEqual(of(extractImports(root), 'src/a/main.js'), { file: 'src/a/main.js', imports: [], unresolved: ['../b'] });
});

test('an import of a package of the repository by name, or by a path inside it, resolves to that package; a longer name does not', t => {
  const root = project(t, {
    'packages/ui/src/app.ts': "import { api } from '@acme/core';\nimport { x } from '@acme/core/internal/x';\nimport react from 'react';\nimport other from '@acme/core-utils';\n",
    'packages/core/index.ts': 'export const api = 1;',
  });
  const found = extractImports(root, [{ name: '@acme/core', dir: 'packages/core' }], new Set(['react']));
  assert.deepEqual(of(found, 'packages/ui/src/app.ts'), { file: 'packages/ui/src/app.ts', imports: ['packages/core/package.json'], unresolved: ['@acme/core-utils'] });
});

test('a path alias or a baseUrl from the nearest tsconfig or jsconfig resolves to its file, comments and trailing commas in the config included', t => {
  const root = project(t, {
    'tsconfig.json': '{\n  // aliases\n  "compilerOptions": { "paths": { "@/*": ["src/*"], "~core": ["src/core/run.ts"], }, },\n}\n',
    'src/cli/main.ts': "import { run } from '@/core/run';\nimport again from '~core';\nimport no from '@/nowhere/x';\n",
    'src/core/run.ts': 'export const run = 1;',
    'web/jsconfig.json': '{ "compilerOptions": { "baseUrl": "." } }',
    'web/pages/home.js': "import { api } from 'lib/api';",
    'web/lib/api.js': 'export const api = 1;',
  });
  const found = extractImports(root);
  assert.deepEqual(of(found, 'src/cli/main.ts'), { file: 'src/cli/main.ts', imports: ['src/core/run.ts'], unresolved: ['@/nowhere/x'] });
  assert.deepEqual(of(found, 'web/pages/home.js').imports, ['web/lib/api.js']);
});
