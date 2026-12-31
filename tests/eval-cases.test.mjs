// Every eval case, checked without running it: the runner can load it, it can score something, and
// no pattern grader passes by echoing the prompt. A case that fails here would waste a paid run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { skills, cases } from '../scripts/attest.mjs';
import { loadCase } from '../skills/eval-authoring/scripts/run-eval.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const all = skills(ROOT).flatMap(skill => cases(ROOT, skill).map(name => ({ label: `${skill}/${name}`, dir: join(ROOT, 'evals', skill, name) })));

/** The literal words a pattern names, with regex syntax and character classes stripped away. */
export const literalTokens = pattern => [...pattern.replace(/\[[^\]]*\]/g, m => (m.length === 3 ? m[1] : ' ')).replace(/\\[a-zA-Z]/g, ' ').matchAll(/[A-Za-z0-9]{3,}/g)].map(m => m[0]);

test('there are eval cases to check', () => assert.ok(all.length > 0));

test('literalTokens sees through single-character classes and drops escapes', () => {
  assert.deepEqual(literalTokens('^## W[h]en n[o]t\\s+to|util\\b'), ['When', 'not', 'util']);
});

for (const { label, dir } of all) {
  test(`${label}: loads, can score, and no pattern echoes the prompt`, () => {
    const c = loadCase(dir);
    assert.ok(c.prompt.length > 0, 'prompt.md has no prompt under its frontmatter');
    assert.ok(c.graders.some(g => g.type !== 'fired'), 'the fire indicator scores nothing: add a scored outcome grader, or the delta is 0 by construction');
    const words = new Set(c.prompt.toLowerCase().match(/[a-z0-9]+/g));
    for (const g of c.graders.filter(x => x.type === 'regex')) {
      assert.doesNotThrow(() => new RegExp(g.pattern, g.flags), `graders/${g.name}.md: pattern does not compile`);
      for (const token of literalTokens(g.pattern)) assert.ok(!words.has(token.toLowerCase()), `graders/${g.name}.md: "${token}" is already in prompt.md, so the run without the skill can pass by repeating the request`);
    }
  });
}
