import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolved, watch, watched } from '../automation/models.mjs';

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

test('what is watched is config, not code: the matrix models that decide nothing, then the aliases listed', () => {
  const cfg = { matrix: [{ agent: 'a', model: 'big', primary: true }, { agent: 'a', model: 'small' }, { agent: 'b', model: 'other' }], watch: ['newest', 'small'] };
  assert.deepEqual(watched(cfg, 'a'), ['small', 'newest']);
  assert.deepEqual(watched({ matrix: cfg.matrix }, 'a'), ['small']);
  const live = JSON.parse(readFileSync(new URL('../gate.config.json', import.meta.url), 'utf8'));
  assert.ok(watched(live, 'claude').length >= 2, 'this repository watches its second matrix model and at least one alias');
  assert.doesNotMatch(readFileSync(new URL('../automation/models.mjs', import.meta.url), 'utf8'), /'(haiku|sonnet|opus|fable)'/, 'no model is named in code');
});

test('the watch prompt caps its spend through the gate, with flags and verdicts the gate really has', () => {
  const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const prompt = read('automation/model-watch.md'), gate = read('scripts/gate.mjs');
  const command = prompt.match(/`node scripts\/gate\.mjs [^`]*`/)[0];
  const flags = command.match(/--[a-z-]+/g);
  assert.ok(flags.includes('--max-cost-usd'), 'the total cap is the gate\'s, not arithmetic the agent does afterwards');
  for (const flag of flags) assert.ok(gate.includes(`'${flag}'`), `gate.mjs reads ${flag}`);
  for (const verdict of prompt.match(/`gate: [A-Z]+(?: spend cap)?/g)) assert.ok(gate.includes(verdict.slice(7)), `gate.mjs prints ${verdict}`);
});
