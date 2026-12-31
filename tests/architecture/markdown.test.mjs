import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEADER, table, mermaid, componentsMd, depsMd, driftMd, modelMd } from '../../skills/architecture/scripts/lib/markdown.mjs';
import { declaredEdges } from '../../skills/architecture/scripts/lib/drift.mjs';

const graph = {
  nodes: [{ id: 'cli', files: 1 }, { id: 'core', files: 2 }, { id: 'web', files: 1 }, { id: 'docs-site', files: 1 }],
  edges: [{ from: 'cli', to: 'core', count: 2 }, { from: 'core', to: 'web', count: 1 }, { from: 'web', to: 'core', count: 1 }],
  cycles: [['core', 'web']], unresolved: [],
};

test('table writes every row, however many, and none without rows', () => {
  assert.equal(table(['n'], Array.from({ length: 103 }, (_, i) => [i])).split('\n').length, 2 + 103);
  assert.equal(table(['a', 'b'], [['x|y', 'two\nlines']]), '| a | b |\n| --- | --- |\n| x\\|y | two lines |');
  assert.equal(table(['a', 'b'], []), 'none');
});

test('mermaid writes a plain name as it is and gives any other name a quoted label', () => {
  const md = mermaid([{ from: 'cli', to: 'core' }, { from: 'apps/web', to: './modules/net' }, { from: 'end', to: 'cli', runtime: true }], ['alone']);
  assert.equal(md, '```mermaid\nflowchart LR\n  alone\n  cli --> core\n  n0["apps/web"] --> n1["./modules/net"]\n  n2["end"] -.-> cli\n```');
});

test('every generated file starts with the header, which names no command and says the generator is not in the repository', () => {
  for (const md of [componentsMd(graph), depsMd([]), driftMd({ undeclared: [], absent: [], unexplained: 0 })]) assert.ok(md.startsWith(HEADER + '\n'));
  assert.match(HEADER, /^<!-- .*not in this repository.* -->$/);
  assert.doesNotMatch(HEADER + modelMd(graph), /\barch\b|\bkit\b|run it/);
});

test('componentsMd states the counts and lists each cycle and each edge as one row', () => {
  const md = componentsMd(graph);
  assert.match(md, /^4 components, 3 import edges, 1 cycle\. /m);
  assert.match(md, /^\| core, web \|$/m);
  assert.match(md, /^\| cli \| core \| 2 \|$/m);
  assert.doesNotMatch(md, /not resolved/);
});

test('componentsMd says so when imports were not resolved, and lists them', () => {
  const md = componentsMd({ ...graph, unresolved: [{ specifier: '@', count: 7, file: 'src/cli/main.ts' }] });
  assert.match(md, /^4 components, 3 import edges, 1 cycle, 7 imports not resolved\. /m);
  assert.match(md, /^## Imports not resolved\n\n.*edges may be missing/m);
  assert.match(md, /^\| @ \| 7 \| src\/cli\/main\.ts \|$/m);
});

test('depsMd puts dependencies with no import found first, calls none of them unused, and shows at most three import sites', () => {
  const md = depsMd([
    { name: 'express', version: '^4', declaredBy: ['app'], importedBy: ['a.js', 'b.js', 'c.js', 'd.js', 'e.js'] },
    { name: 'leftpad', version: '^1', declaredBy: ['app'], importedBy: [] },
  ]);
  assert.match(md, /^2 declared, 1 with no import found\. /m);
  assert.doesNotMatch(md, /\| unused \||\| yes \|/);
  assert.ok(md.indexOf('| leftpad |') < md.indexOf('| express |'));
  assert.match(md, /^\| leftpad \| \^1 \| app \| none found \|$/m);
  assert.match(md, /^\| express \| \^4 \| app \| a\.js, b\.js, c\.js \(\+2 more\) \|$/m);
});

test('driftMd leads with the verdict, names each edge with its direction, and lists model lines it could not read', () => {
  assert.match(driftMd({ undeclared: [], absent: [], unexplained: 0 }), /^Verdict: clean\b/m);
  const md = driftMd({ undeclared: [{ from: 'cli', to: 'util', count: 1 }], absent: [{ from: 'web', to: 'db' }], unexplained: 2 }, ['a ==> b']);
  assert.match(md, /^Verdict: 2 unexplained edges\b/m);
  assert.match(md, /^\| cli \| util \| 1 \|$/m);
  assert.match(md, /^\| web \| db \|$/m);
  assert.match(md, /^\| a ==> b \|$/m);
});

test('modelMd seeds a model that reads back as exactly the code edges', () => {
  const odd = { nodes: [...graph.nodes, { id: 'apps/web', files: 1 }], edges: [...graph.edges, { from: 'apps/web', to: 'cli', count: 1 }] };
  const md = modelMd(odd);
  assert.ok(!md.startsWith(HEADER), 'the model belongs to the project, never marked generated');
  assert.deepEqual(declaredEdges(md), { edges: odd.edges.map(({ from, to }) => ({ from, to, runtime: false })), unread: [] });
});
