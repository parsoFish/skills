// The facts the eval cases' rubrics state, checked against what each fixture builds.
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { project, SCRIPTS } from './helpers.mjs';

const CASES = fileURLToPath(new URL('../../evals/architecture/', import.meta.url));
const built = (t, name) => {
  const root = project(t, {});
  const made = spawnSync('bash', [join(CASES, name, 'fixture.sh')], { cwd: root, encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const run = spawnSync('node', [join(SCRIPTS, 'arch.mjs')], { cwd: root, encoding: 'utf8' });
  return { run, doc: file => readFileSync(join(root, 'docs/architecture', file), 'utf8') };
};

test('the service fixture has one cycle of five and seven dependencies nothing imports', t => {
  const { run, doc } = built(t, 'documents-a-typescript-service');
  assert.match(run.stdout, /^42 components, 169 import edges, 1 cycle · 29 dependencies, 7 with no import found$/m);
  assert.match(doc('components.md'), /^\| metrics, notify, orders, payments, pricing \|$/m);
  assert.doesNotMatch(doc('components.md'), /not resolved/, 'every import of the fixture resolves');
  assert.deepEqual(doc('deps.md').match(/^\| \S+ (?=.*\| none found \|$)/gm), ['| axios ', '| dayjs ', '| handlebars ', '| leftpad ', '| passport ', '| pg ', '| winston ']);
});

test('the drift fixture has exactly one undeclared import and one declared edge the code lacks', t => {
  const { run, doc } = built(t, 'reports-drift-in-both-directions');
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(run.stdout.split('\n').filter(l => l.startsWith('drift: ')), [
    'drift: 2 unexplained edges',
    'drift: webhooks -> cart is imported in the code and not declared in docs/architecture/model.md',
    'drift: email -> gateway is declared in docs/architecture/model.md and not imported in the code',
  ]);
  assert.match(doc('drift.md'), /^Verdict: 2 unexplained edges\./m);
});
