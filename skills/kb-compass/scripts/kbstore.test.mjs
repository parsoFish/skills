import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Run a Python snippet against the module and return the JSON it prints. */
function py(code) {
  const r = spawnSync('python3', ['-B', '-c', `import sys, json; sys.path.insert(0, ${JSON.stringify(HERE)})\n${code}`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const page = (id, over) => ({ id, source: 's', words: 100, edits: 1, edits_year: 0, reads: null, refs: 0, updated: 1, reviewed: null, cycle: 180, keep: 0, broken: [], changed_files: 0, ...over });
const score = pages => py(`import kbstore as S\nfrom kbdocs import DEFAULT\nprint(json.dumps(S.score(json.loads(${JSON.stringify(JSON.stringify(pages))}), DEFAULT)))`);

test('long, often-edited pages outrank an untouched one of the same age', () => {
  const [a, b] = score([page('a', { words: 4000, edits: 40, edits_year: 9 }), page('b')]);
  assert.ok(a.priority > b.priority);
});

test('a broken link is evidence, so it lifts a page to at least half', () => {
  const r = score([page('a', { broken: ['x.md'] }), page('b', { words: 900 })]);
  assert.ok(r[0].priority >= 0.5);
});

test('a review of the current version lowers priority until it falls due', () => {
  const now = Date.now() / 1000;
  const r = score([page('a', { words: 900, updated: now - 9e6, reviewed: now - 60 }), page('b')]);
  assert.ok(r[0].priority < 0.01);
  assert.equal(r[0].overdue, false);
});

test('unused old pages are archive candidates unless marked critical', () => {
  const r = score([page('a'), page('b', { keep: 1 }), page('c', { refs: 9 })]);
  assert.deepEqual(r.map(p => p.group), ['Archive candidate', 'Rare but critical', 'Relied on, due']);
});

test('split hides front matter and keeps true line numbers', () => {
  const r = py('import kbstore as S\nprint(json.dumps(S.split("---\\ntitle: x\\n---\\n# One\\nbody\\n## Two\\nmore")))');
  assert.deepEqual(r, [['One', 4, 'body'], ['Two', 6, 'more']]);
});
