import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolved, watch } from '../automation/models.mjs';

const usage = (model, costUSD) => ({ [model]: { costUSD } });

test('resolved reads the model that answered from the CLI\'s own report', () => {
  assert.equal(resolved(JSON.stringify({ is_error: false, modelUsage: usage('m-5-6', 0.02) })), 'm-5-6');
  const withHelper = { modelUsage: { ...usage('small', 0.001), ...usage('m-5-6', 0.02) } };
  assert.equal(resolved(JSON.stringify(withHelper)), 'm-5-6', 'the model that did the work, not one that titled the session');
});

test('resolved refuses a run that failed or named no model, rather than guess', () => {
  assert.throws(() => resolved(JSON.stringify({ is_error: true, result: 'unknown model', modelUsage: {} })), /unknown model/);
  assert.throws(() => resolved(JSON.stringify({ is_error: false })), /no model/);
  assert.throws(() => resolved('not json'));
});

test('watch lists each reachable model once, with what is left to measure, and names the ones to run', () => {
  const probe = alias => ({ haiku: 'h-5', sonnet: 's-5', best: 's-5' })[alias] ?? (() => { throw new Error(`no such alias ${alias}`); })();
  const unmeasured = id => ({ 'a/h-5': 3, 'a/s-5': 0 })[id];
  assert.deepEqual(watch('a', ['haiku', 'sonnet', 'best', 'gone'], probe, unmeasured), {
    agent: 'a',
    models: [{ model: 'h-5', aliases: ['haiku'], unmeasured: 3 }, { model: 's-5', aliases: ['sonnet', 'best'], unmeasured: 0 }],
    unavailable: { gone: 'no such alias gone' },
    missing: ['h-5'],
  });
});
