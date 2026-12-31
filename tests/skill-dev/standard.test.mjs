// The standard is a contract with three other parties: the lint that enforces part of it, the
// weight budgets it quotes, and the sources it was taken from (sources.md, beside this file).
// These tests keep the four in step, and hold the authoring skill to its own rule about what
// every run reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHECKS } from '../../scripts/lint-skills.mjs';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const SKILL = read('../../skills/skill-dev/SKILL.md');
const STANDARD = read('../../skills/skill-dev/references/standard.md');
const SESSION = read('../../skills/skill-dev/references/session.md');
const SOURCES = read('./sources.md');
const budgets = JSON.parse(read('../../weight.json')).budgets;

/** id -> the rule's text, from its bullet to the next bullet or blank line. */
const rules = Object.fromEntries([...STANDARD.matchAll(/^- \*\*(S\d\d)\*\* ([\s\S]*?)(?=\n- \*\*S|\n\n|\n?(?![\s\S]))/gm)].map(m => [m[1], m[2].replace(/\s+/g, ' ')]));
const ids = Object.keys(rules);
/** id -> { keys, enforcement } from the "By rule" list of sources.md. */
const byRule = Object.fromEntries([...SOURCES.matchAll(/^- (S\d\d) ([A-Z0-9 ]+): (.+)$/gm)].map(m => [m[1], { keys: m[2].split(' '), enforcement: m[3] }]));

test('rules are numbered from S01 without a gap', () => {
  assert.ok(ids.length > 0);
  assert.deepEqual(ids, ids.map((_, i) => `S${String(i + 1).padStart(2, '0')}`));
  assert.equal((STANDARD.match(/\*\*S\d\d\*\*/g) ?? []).length, ids.length, 'every rule is its own bullet');
});

test('every rule has a source, and names what enforces it or says that nothing does', () => {
  assert.deepEqual(Object.keys(byRule), ids);
  const legend = SOURCES.slice(0, SOURCES.indexOf('## By rule'));
  for (const [id, { keys, enforcement }] of Object.entries(byRule)) {
    for (const k of keys) assert.match(legend, new RegExp(`(^- |, |;\\s+)${k}[ ,:]`, 'm'), `${id} cites ${k}, which sources.md does not define`);
    assert.match(enforcement, /\b(lint|weight|eval|test|unenforced)\b/, id);
  }
  // No second reader exists here, so "review" enforces nothing. A rule nothing checks is a decision: this list changes with it.
  assert.doesNotMatch(SOURCES.slice(SOURCES.indexOf('## By rule')), /\breview\b/);
  assert.deepEqual(Object.keys(byRule).filter(id => /^unenforced/.test(byRule[id].enforcement)), ['S07', 'S09', 'S11', 'S12', 'S13', 'S18', 'S23']);
});

test('every lint check enforces a rule, and every check a rule names exists', () => {
  const cited = new Set(Object.values(byRule).flatMap(r => [...r.enforcement.matchAll(/lint ([a-z-]+)/g)].map(m => m[1])));
  assert.deepEqual([...cited].sort(), Object.keys(CHECKS).sort());
});

test('S14 quotes the budgets weight.json enforces', () => {
  const s14 = rules.S14.replace(/,(?=\d{3})/g, '');
  for (const k of ['always', 'trigger', 'demand', 'disk', 'files']) assert.match(s14, new RegExp(`\\b${budgets[k]}\\b`), k);
});

test('what every run reads fits the body budget: SKILL.md and the standard together (S15)', () => {
  assert.match(SKILL, /Read \[references\/standard\.md\]\(references\/standard\.md\) in full first/);
  const body = SKILL.replace(/^---\n[\s\S]*?\n---\n/, '');
  const load = Buffer.byteLength(body) + Buffer.byteLength(STANDARD);
  assert.ok(load <= budgets.trigger, `${load} bytes read on every run, budget ${budgets.trigger}`);
});

test('the skill cites rules that exist, one at a time: a range drifts when a rule is added (S13)', () => {
  for (const [name, text] of [['SKILL.md', SKILL], ['session.md', SESSION]]) {
    assert.doesNotMatch(text, /S\d\d (to|through) S\d\d|S\d\d-S?\d\d/, `${name} cites a range`);
    for (const [id] of text.matchAll(/\bS\d\d\b/g)) assert.ok(rules[id], `${name} cites ${id}`);
  }
});

test('the published folder cites nothing: sources name their publishers, a skill names none (S16)', () => {
  for (const [name, text] of [['SKILL.md', SKILL], ['standard.md', STANDARD], ['session.md', SESSION]]) assert.doesNotMatch(text, /sources\.md|https?:/, name);
});
