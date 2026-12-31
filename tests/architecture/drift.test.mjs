import { test } from 'node:test';
import assert from 'node:assert/strict';
import { declaredEdges, drift } from '../../skills/architecture/scripts/lib/drift.mjs';

const model = (...lines) => `# Declared model\n\nProse about \`a --> b\` is not an edge.\n\n\`\`\`mermaid\nflowchart LR\n${lines.join('\n')}\n\`\`\`\n`;
const e = (from, to, runtime = false) => ({ from, to, runtime });

test('declaredEdges reads the mermaid block: solid is checked, dotted is not, a quoted label on a numbered node is the name', () => {
  assert.deepEqual(declaredEdges(model('  cli --> core', '  web -.-> queue', '  n0["packages/ui"] -->|renders| n1["core.api"]', '  n1 --> cli', '  lonely')), {
    edges: [e('cli', 'core'), e('web', 'queue', true), e('packages/ui', 'core.api'), e('core.api', 'cli')], unread: [],
  });
});

test('declaredEdges reads mermaid as people write it: no spaces, a chain, a semicolon, a comment, a labelled node', () => {
  assert.deepEqual(declaredEdges(model('  a-->b', '  b --> c --> d;', '  %% a note', '  cli["Command line"] --> a-b', 'graph TD')), {
    edges: [e('a', 'b'), e('b', 'c'), e('c', 'd'), e('cli', 'a-b')], unread: [],
  });
});

test('a line of the block that is not an edge it can read is returned, never dropped', () => {
  assert.deepEqual(declaredEdges(model('  a ==> b', '  a -- uses --> b', '  subgraph Core', '  a --> b')), { edges: [e('a', 'b')], unread: ['a ==> b', 'a -- uses --> b', 'subgraph Core'] });
});

test('a file without a mermaid block declares no model', () => {
  assert.equal(declaredEdges('# Data model\n\nOur entities: user --> order.\n'), null);
});

const graph = edges => ({ edges: edges.map(([from, to, count = 1]) => ({ from, to, count })) });

test('a model that matches the code is clean', () => {
  assert.deepEqual(drift([e('cli', 'core')], graph([['cli', 'core', 3]])), { undeclared: [], absent: [], unexplained: 0 });
});

test('an import the model never declared is drift', () => {
  const d = drift([e('cli', 'core')], graph([['cli', 'core'], ['cli', 'util', 2]]));
  assert.deepEqual(d.undeclared, [{ from: 'cli', to: 'util', count: 2 }]);
  assert.equal(d.unexplained, 1);
});

test('a declared import the code no longer has is drift, and direction matters', () => {
  const d = drift([e('core', 'cli')], graph([['cli', 'core']]));
  assert.deepEqual(d.absent, [{ from: 'core', to: 'cli' }]);
  assert.deepEqual(d.undeclared, [{ from: 'cli', to: 'core', count: 1 }]);
  assert.equal(d.unexplained, 2);
});

test('a dotted edge is never checked and never explains an import', () => {
  const d = drift([e('web', 'queue', true), e('cli', 'core', true)], graph([['cli', 'core']]));
  assert.deepEqual(d.absent, []);
  assert.deepEqual(d.undeclared, [{ from: 'cli', to: 'core', count: 1 }]);
});
