// The command end to end, on throwaway projects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync, appendFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { project, SCRIPTS } from './helpers.mjs';

const arch = (...args) => { const r = spawnSync('node', [join(SCRIPTS, 'arch.mjs'), ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const tree = dir => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)).sort().map(p => [p.slice(dir.length + 1), readFileSync(p, 'utf8')]));
const doc = (root, name) => readFileSync(join(root, 'docs/architecture', `${name}.md`), 'utf8');
const js = {
  'package.json': JSON.stringify({ name: 'e2e', dependencies: { express: '^4', leftpad: '^1' } }),
  'src/cli/main.js': "import { run } from '../core/run.js'; import { serve } from '../web/server.js'; import express from 'express';",
  'src/core/run.js': 'export const run = () => 1;',
  'src/core/back.js': "import { serve } from '../web/server.js';",
  'src/web/server.js': "import { run } from '../core/run.js'; export const serve = () => run();",
};
const drifted = t => {
  const root = project(t, js);
  arch(root);
  mkdirSync(join(root, 'src/util'));
  writeFileSync(join(root, 'src/util/helper.js'), 'export const h = 1;');
  appendFileSync(join(root, 'src/cli/main.js'), " import { h } from '../util/helper.js';");
  return root;
};

test('a first run writes the tables and seeds the model, touches nothing else, and says the model was not checked', t => {
  const root = project(t, js);
  const before = tree(root);
  const r = arch(root);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^3 components, 4 import edges, 1 cycle · 2 dependencies, 1 with no import found\n/);
  assert.match(r.out, /^drift: not checked, .*docs\/architecture\/model\.md did not exist and was seeded from the code in this run$/m);
  const after = tree(root);
  assert.deepEqual(Object.keys(after).filter(f => !(f in before)), ['docs/architecture/components.md', 'docs/architecture/deps.md', 'docs/architecture/model.md']);
  for (const f of Object.keys(before)) assert.equal(after[f], before[f], `${f} changed`);
  assert.match(after['docs/architecture/components.md'], /^\| core, web \|$/m);
  assert.match(after['docs/architecture/deps.md'], /^\| leftpad \| \^1 \| e2e \| none found \|$/m);
});

test('a second run checks the seeded model, is clean, and a third writes byte-identical files', t => {
  const root = project(t, js);
  arch(root);
  const r = arch(root);
  assert.equal(r.code, 0);
  assert.match(r.out, /^drift: clean$/m);
  assert.match(doc(root, 'drift'), /^Verdict: clean\b/m);
  const second = tree(root);
  arch(root);
  assert.deepEqual(tree(root), second);
});

test('packages import each other by name whatever declares the workspace, and two directories with one name stay apart', t => {
  const root = project(t, {
    'package.json': JSON.stringify({ name: 'mono' }),
    'pnpm-workspace.yaml': 'packages:\n  - apps/*\n  - packages/*\n',
    'apps/web/package.json': JSON.stringify({ name: 'web-app', dependencies: { '@m/web': 'workspace:*', lodash: '4' } }),
    'apps/web/src/index.ts': "import { w } from '@m/web'; import _ from 'lodash';",
    'packages/web/package.json': JSON.stringify({ name: '@m/web' }),
    'packages/web/src/index.ts': 'export const w = 1;',
  });
  assert.match(arch(root).out, /^2 components, 1 import edge, 0 cycles · 1 dependency, 0 with no import found\n/);
  assert.match(doc(root, 'components'), /^\| apps\/web \| packages\/web \| 1 \|$/m);
  assert.match(doc(root, 'deps'), /^\| lodash \| 4 \| web-app \| apps\/web\/src\/index\.ts \|$/m);
});

test('an import that resolves to nothing is counted and listed, never dropped', t => {
  const root = project(t, { 'src/cli/main.ts': "import { run } from '#/core/run';", 'src/core/run.ts': 'export const run = 1;' });
  assert.match(arch(root).out, /^2 components, 0 import edges, 0 cycles, 1 import not resolved$/m);
  assert.match(doc(root, 'components'), /^\| # \| 1 \| src\/cli\/main\.ts \|$/m);
});

test('a new import the model does not declare exits 1 and is named in drift.md; declaring it clears it', t => {
  const root = drifted(t);
  const r = arch(root);
  assert.equal(r.code, 1);
  assert.match(r.out, /drift: 1 unexplained edge$/m);
  assert.match(r.out, /^drift: cli -> util is imported in the code and not declared in .*model\.md$/m);
  assert.equal(r.err, '');
  assert.match(doc(root, 'drift'), /^Verdict: 1 unexplained edge\b/m);
  assert.match(doc(root, 'drift'), /^\| cli \| util \| 1 \|$/m);
  const model = join(root, 'docs/architecture/model.md');
  writeFileSync(model, readFileSync(model, 'utf8').replace('  cli --> core', '  cli-->core-->web\n  cli --> util;'));
  assert.equal(arch(root).code, 0);
});

test('a model line that is not a readable edge is reported on stderr and in drift.md', t => {
  const root = drifted(t);
  const model = join(root, 'docs/architecture/model.md');
  writeFileSync(model, readFileSync(model, 'utf8').replace('  cli --> core', '  cli --> core\n  cli ==> util'));
  const r = arch(root);
  assert.equal(r.code, 1);
  assert.match(r.err, /^arch: .*model\.md: not read as an edge: cli ==> util$/m);
  assert.match(doc(root, 'drift'), /^\| cli ==> util \|$/m);
});

test('every drift edge is in drift.md and the terminal is cut at twenty', t => {
  const files = { 'docs/architecture/model.md': '```mermaid\nflowchart LR\n  a\n```\n' };
  for (let i = 0; i < 125; i++) { files[`src/a/f${i}.js`] = `import '../t${i}/x.js';`; files[`src/t${i}/x.js`] = ''; }
  const root = project(t, files);
  const r = arch(root);
  assert.equal(r.code, 1);
  assert.equal(r.out.split('\n').filter(l => /^drift: a -> /.test(l)).length, 20);
  assert.match(r.out, /^drift: 105 more in .*drift\.md$/m);
  assert.equal(doc(root, 'drift').split('\n').filter(l => /^\| a \| t\d+ \| 1 \|$/.test(l)).length, 125);
  assert.equal(doc(root, 'components').split('\n').filter(l => /^\| a \| t\d+ \| 1 \|$/.test(l)).length, 125);
});

test('the model is never rewritten once it exists', t => {
  const text = '```mermaid\nflowchart LR\n  cli --> core\n```\n';
  const root = project(t, { ...js, 'docs/architecture/model.md': text });
  assert.equal(arch(root).code, 1);
  assert.equal(doc(root, 'model'), text);
});

test('a file in the way, a generated name or a model.md that declares no model, exits 2 with nothing written', t => {
  for (const [name, text] of [['deps.md', '# mine\n'], ['model.md', '# Data model\n\nOur entities: user, order.\n']]) {
    const root = project(t, { ...js, [`docs/architecture/${name}`]: text });
    const r = arch(root);
    assert.equal(r.code, 2);
    assert.match(r.err, /^arch: /);
    assert.ok(r.err.includes(`docs/architecture/${name} `), r.err);
    assert.deepEqual(readdirSync(join(root, 'docs/architecture')), [name]);
  }
});

test('a generated table whose subject left the repository is removed on the next run', t => {
  const root = project(t, js);
  arch(root);
  rmSync(join(root, 'package.json'));
  arch(root);
  assert.equal(existsSync(join(root, 'docs/architecture/deps.md')), false);
  assert.equal(existsSync(join(root, 'docs/architecture/components.md')), true);
});

test('a repository with no JavaScript or TypeScript says so, writes nothing and exits 2', t => {
  const root = project(t, { 'app/main.py': 'from app import core\n', 'pyproject.toml': '[project]\n', 'main.tf': 'resource "aws_vpc" "main" {\n}\n' });
  const r = arch(root);
  assert.equal(r.code, 2);
  assert.match(r.err, /^arch: nothing to extract.*no JavaScript or TypeScript source/);
  assert.equal(existsSync(join(root, 'docs')), false);
});

test('a manifest without source is not checked for drift, and says why', t => {
  const r = arch(project(t, { 'package.json': JSON.stringify({ name: 'only', dependencies: { zod: '3' } }) }));
  assert.equal(r.code, 0);
  assert.match(r.out, /^drift: not checked, no source file to read imports from$/m);
});

test('a package.json that does not parse exits 2 and names the file, with no stack trace', t => {
  const root = project(t, { ...js, 'package.json': '{ not json' });
  const r = arch(root);
  assert.equal(r.code, 2);
  assert.match(r.err, /^arch: .*package\.json: /);
  assert.doesNotMatch(r.err, /\n\s+at /);
  assert.equal(existsSync(join(root, 'docs')), false);
});

test('--help prints usage and exits 0; an unknown option or a second root exits 2 without writing', t => {
  const h = arch('--help');
  assert.equal(h.code, 0);
  assert.match(h.out, /^usage: node arch\.mjs \[root\]\n/);
  const root = project(t, js);
  for (const bad of [[root, '--nope'], [root, root]]) assert.equal(arch(...bad).code, 2);
  assert.equal(existsSync(join(root, 'docs')), false);
});

test('the command works when started through a symlink and from a path with a space', t => {
  const dir = project(t, {}), root = project(t, js);
  mkdirSync(join(dir, 'my skills'));
  symlinkSync(SCRIPTS, join(dir, 'my skills', 'scripts'));
  const r = spawnSync('node', [join(dir, 'my skills', 'scripts', 'arch.mjs'), root], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /3 components/);
});
