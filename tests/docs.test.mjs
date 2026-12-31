// Docs as tests: what the repository's own instructions name must exist, and the instructions
// stay small, single and provider-neutral. Nothing here runs a command or spends anything.
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { CATALOG_END } from '../scripts/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOCS = ['AGENTS.md', 'README.md', 'docs/gate-runbook.md']; // CLAUDE.md holds nothing to check: see its own test
const AGENTS_CAP = 6000; // bytes: the one file every agent session reads in full
const read = rel => readFileSync(join(ROOT, rel), 'utf8');
const pkg = JSON.parse(read('package.json'));
// What a person wrote. The generated catalog quotes eval prompts and names the agent and model that
// measured: it is evidence, rendered and tested by the report generator, not instruction.
const written = doc => read(doc).replace(/<!-- skills-catalog:start[\s\S]*?<!-- skills-catalog:end -->/, '');
const each = find => DOCS.flatMap(doc => find(written(doc)).map(found => [doc, found]));
const none = (offenders, what) => assert.deepEqual(offenders, [], `${what}: ${offenders.join(' | ')}`);

/** Every repository command a doc names: [the script files behind it, the rest of its code span]. */
function commands(text) {
  const files = script => [...script.matchAll(/\bnode\s+([\w./-]+\.mjs)/g)].map(m => m[1]);
  return [...text.matchAll(/\b(?:npm run\s+([\w:-]+)|node\s+([\w./-]+\.mjs))([^`\n]*)/g)]
    .map(([, name, file, tail]) => ({ name, files: file ? [file] : files(pkg.scripts[name] ?? ''), tail }));
}

test('every `npm run <x>` the docs name is a script in package.json', () => {
  none(each(t => commands(t).filter(c => c.name && !(c.name in pkg.scripts)).map(c => c.name)).map(([doc, name]) => `${doc}: npm run ${name}`), 'not in package.json');
});

test('every npm script is named by the docs, a workflow or another script: none is dead', () => {
  const named = [...DOCS.map(read), read('.github/workflows/ci.yml'), ...Object.values(pkg.scripts)].join('\n');
  none(Object.keys(pkg.scripts).filter(name => name !== 'test' && !named.includes(`npm run ${name}`)), 'npm scripts nothing names');
});

test('every `node <file>.mjs` the docs name exists', () => {
  none(each(t => commands(t).flatMap(c => c.files).filter(f => !f.includes('SKILL_DIR') && !existsSync(join(ROOT, f)))).map(([doc, f]) => `${doc}: ${f}`), 'missing');
});

test('every --flag the docs give a repository command is one its script reads', () => {
  const unknown = each(t => commands(t).flatMap(c => (c.tail.match(/(?<![\w-])--[a-z][a-z-]*/g) ?? [])
    .filter(flag => !c.files.some(f => existsSync(join(ROOT, f)) && read(f).includes(`'${flag}'`)))
    .map(flag => `${c.name ?? c.files[0]} ${flag}`)));
  none(unknown.map(([doc, found]) => `${doc}: ${found}`), 'flags no script reads');
  // A flag in a code span of its own belongs to the command the sentence is about: one of scripts/.
  const scripts = readdirSync(join(ROOT, 'scripts')).map(f => read(`scripts/${f}`)).join('\n');
  none(each(t => [...t.matchAll(/`(--[a-z][a-z-]*)[^`\n]*`/g)].map(m => m[1]).filter(flag => !scripts.includes(`'${flag}'`))).map(([doc, flag]) => `${doc}: ${flag}`), 'flags no script under scripts/ reads');
});

test('every relative link in the docs resolves', () => {
  const links = t => [...t.matchAll(/\]\(([^)\s]+)\)/g)].map(m => m[1]).filter(l => !/^(https?:|mailto:|#)/.test(l));
  none(DOCS.flatMap(doc => links(written(doc)).filter(l => !existsSync(join(dirname(join(ROOT, doc)), l.split('#')[0]))).map(l => `${doc} -> ${l}`)), 'broken links');
});

test(`AGENTS.md is the one entry point and stays within ${AGENTS_CAP} bytes`, () => {
  const size = Buffer.byteLength(read('AGENTS.md'));
  assert.ok(size <= AGENTS_CAP, `AGENTS.md is ${size} bytes: cut something before adding`);
  assert.ok(!existsSync(join(ROOT, 'CONTRIBUTING.md')), 'CONTRIBUTING.md is back: AGENTS.md and the two authoring skills already say it');
});

test('CLAUDE.md only imports AGENTS.md: one import line and at most one sentence', () => {
  const lines = read('CLAUDE.md').split('\n').filter(l => l.trim());
  assert.ok(lines.includes('@AGENTS.md') && lines.length <= 2 && Buffer.byteLength(lines.join('')) <= 200,
    'CLAUDE.md must be the line "@AGENTS.md" plus at most one sentence: a second copy of the instructions rots');
});

test('the docs name no provider: lint.config.json neutral.anyCase, as whole words', () => {
  const terms = JSON.parse(read('lint.config.json')).neutral.anyCase;
  const found = each(t => terms.filter(term => new RegExp(`(?<![A-Za-z])${term}(?![A-Za-z])`, 'i').test(t)));
  none(found.map(([doc, term]) => `${doc}: ${term}`), 'provider terms');
});

test('README carries both catalog markers, in order, for the report generator to fill', () => {
  const readme = read('README.md'), start = readme.indexOf('<!-- skills-catalog:start');
  assert.ok(start >= 0 && readme.indexOf(CATALOG_END) > start);
});

// The runbook is a table: a line the gate prints, in a code span, then what to do about it.
const SOURCES = ['scripts/gate.mjs', 'scripts/attest.mjs', 'scripts/weight.mjs', 'skills/eval-authoring/scripts/run-eval.mjs'].map(read).join('\n');
const keys = () => [...read('docs/gate-runbook.md').matchAll(/^\| `([^`]+)` \|/gm)].map(m => m[1]);
const steps = () => [...read('scripts/gate.mjs').matchAll(/\brun\('(\w+)'/g)].map(m => `gate: FAIL ${m[1]}`);
const reasons = () => [...read('scripts/attest.mjs').matchAll(/reasons\.push\([`']([a-z][a-z -]*[a-z])/g)].map(m => m[1]);

test('the runbook has a row for every step the gate runs and every reason attest gives', () => {
  assert.ok(steps().length >= 3 && reasons().length >= 6, 'the gate or attest changed shape: fix how this test reads them');
  none([...steps(), ...reasons()].filter(line => !keys().some(k => k.startsWith(line))), 'no runbook row');
});

test('every runbook row is a line the gate can print (… stands for a value)', () => {
  const printable = key => steps().includes(key) || new RegExp(key.replace(/^gate: /, '').split('…').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*?')).test(SOURCES);
  assert.ok(keys().length > 0, 'the runbook has no rows');
  none(keys().filter(k => !printable(k)), 'rows nothing prints');
});
