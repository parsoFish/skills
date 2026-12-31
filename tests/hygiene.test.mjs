// Repo-wide hygiene: every source file is text, every external tool is pinned once and used, and
// the test suite leaves nothing behind. Size is judged by scripts/weight.mjs, not here.
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { listFiles } from '../scripts/weight.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEXT_SOURCE = /\.(mjs|js|ts|md|json|ya?ml|sh)$/;
// Tool-written evidence quotes whatever a measured run printed; it chooses no version.
const EVIDENCE = /^evals\/(attest\/|REPORT\.md$|ledger\.md$)/;
const read = rel => readFileSync(join(ROOT, rel), 'utf8');
// Every file that is or would be committed and still exists.
const sources = () => listFiles(ROOT).filter(f => TEXT_SOURCE.test(f));
const tools = () => Object.entries(JSON.parse(read('tools.json')));

test('no source file holds a control byte below tab: git would diff it as binary', () => {
  const files = sources();
  assert.ok(files.length > 0, 'expected at least one source file');
  const offenders = files.filter(f => readFileSync(join(ROOT, f)).some(byte => byte < 0x09));
  assert.deepEqual(offenders, [], `control byte below 0x09 in: ${offenders.join(', ')}`);
});

test('tools.json holds exact versions, never a range or a tag', () => {
  const loose = tools().filter(([, version]) => !/^\d+\.\d+\.\d+$/.test(version)).map(([name, version]) => `${name}: ${version}`);
  assert.deepEqual(loose, []);
});

test('every tool is pinned in exactly one place: no `name@version` outside tools.json', () => {
  const offenders = [];
  for (const f of sources().filter(f => f !== 'tools.json' && !EVIDENCE.test(f))) {
    const text = read(f);
    for (const [name, version] of tools()) if (text.includes(`${name}@${version}`)) offenders.push(`${f}: ${name}@${version}`);
  }
  assert.deepEqual(offenders, [], `version literal(s) outside tools.json: ${offenders.join(', ')}`);
});

test('no dead pin: something that reads tools.json uses each tool it lists', () => {
  const readers = sources().filter(f => f.endsWith('.mjs') && f !== 'tests/hygiene.test.mjs' && read(f).includes('tools.json')).map(read);
  const dead = tools().map(([name]) => name).filter(name => !readers.some(text => text.includes(`.${name}`) || text.includes(`['${name}']`)));
  assert.deepEqual(dead, [], `pinned in tools.json but read by nothing: ${dead.join(', ')}`);
});

// Scratch repositories left in the temp dir are look-alike answers for a measured run without the
// skill, and test files live in tests/ only: a published skill ships none.
test('npm test covers tests/ only and runs in a temp dir it removes', () => {
  const script = JSON.parse(read('package.json')).scripts.test;
  assert.match(script, /TMPDIR=\$\(mktemp -d\)/);
  assert.match(script, /trap 'rm -rf "\$TMPDIR"' EXIT/);
  assert.deepEqual(script.match(/"[^"]*\.test\.mjs"/g), ['"tests/**/*.test.mjs"']);
});

// A command that compares its own URL with argv[1] as typed does nothing, silently and with exit 0,
// when it is started through a symlink (how an installed skill is reached) or from a path that holds
// a space: a false green. Every command compares real paths instead.
test('every command runs when started through a symlink and from a path with a space', t => {
  const mains = sources().filter(f => f.endsWith('.mjs') && !f.startsWith('tests/') && /process\.argv\[1\]/.test(read(f)));
  assert.ok(mains.length >= 9, `expected the commands, found ${mains.join(', ')}`);
  const naive = mains.filter(f => !read(f).includes('realpathSync(process.argv[1])'));
  assert.deepEqual(naive, [], 'the main guard must compare real paths');
  const dir = mkdtempSync(join(tmpdir(), 'hygiene-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'my checkout'));
  symlinkSync(ROOT, join(dir, 'my checkout', 'repo'));
  // RUN_EVAL_INSIDE makes the gate refuse before it runs anything (it would start this suite again)
  const run = (rel, ...args) => spawnSync('node', [join(dir, 'my checkout', 'repo', rel), ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RUN_EVAL_INSIDE: '1' } });
  assert.match(run('skills/eval-authoring/scripts/run-eval.mjs', '--help').stdout, /^usage: /);
  assert.match(run('scripts/weight.mjs', '--json').stdout, /"rows"/);
  assert.match(run('scripts/attest.mjs').stderr, /^usage: /);
  assert.match(run('scripts/release.mjs').stderr, /usage:/);
  assert.match(run('scripts/gate.mjs').stdout, /^gate: FAIL refusing/);
});
