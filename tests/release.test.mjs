import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { bumpVersion, isoDate, addUnreleased, rollChangelog, changelogSection, bumpAll } from '../scripts/release.mjs';

// Everything a test creates in the temp dir is removed: a leftover copy of a skill is a look-alike
// answer for a later measured run.
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));
const scratch = prefix => made[made.push(mkdtempSync(join(tmpdir(), prefix))) - 1];


const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('bumpVersion bumps the right segment and resets the ones below it', () => {
  assert.equal(bumpVersion('1.2.3', 'patch'), '1.2.4');
  assert.equal(bumpVersion('1.2.3', 'minor'), '1.3.0');
  assert.equal(bumpVersion('1.2.3', 'major'), '2.0.0');
});

test('bumpVersion rejects a bad version or an unknown level', () => {
  assert.throws(() => bumpVersion('v1.2.3', 'patch'), /not a semver version/);
  assert.throws(() => bumpVersion('1.2.3', 'medium'), /unknown bump level/);
});

test('isoDate formats a Date as YYYY-MM-DD', () => {
  assert.equal(isoDate(new Date('2026-09-13T02:10:00.000Z')), '2026-09-13');
});

const CHANGELOG = [
  '# Changelog',
  '',
  'All notable changes to this repo. Conventional commits drive entries; one line per skill change.',
  '',
  '## Unreleased',
  '- feat: a',
  '- fix: b',
  '',
  '## 0.1.0 — 2026-09-12',
  '- feat(architecture): scaffold',
  '',
].join('\n');
const EMPTY = '# Changelog\n\n## Unreleased\n\n## 0.1.0 — 2026-09-12\n- x\n';

test('addUnreleased puts one line at the top of the Unreleased section, with or without a leading dash', () => {
  assert.match(addUnreleased(CHANGELOG, 'fix: c'), /## Unreleased\n- fix: c\n- feat: a\n- fix: b\n/);
  assert.match(addUnreleased(EMPTY, '- fix: c'), /## Unreleased\n- fix: c\n\n## 0\.1\.0/);
  assert.throws(() => addUnreleased('# Changelog\n', 'x'), /no "## Unreleased" section/);
});

test('rollChangelog moves Unreleased to a dated heading and leaves a fresh empty Unreleased', () => {
  const out = rollChangelog(CHANGELOG, '0.2.0', '2026-09-13');
  assert.match(out, /## Unreleased\n\n## 0\.2\.0 — 2026-09-13\n- feat: a\n- fix: b\n/);
  assert.match(out, /## 0\.1\.0 — 2026-09-12\n- feat\(architecture\): scaffold/);
  const freshIdx = out.indexOf('## Unreleased');
  const nextHeadingIdx = out.indexOf('##', freshIdx + '## Unreleased'.length);
  assert.equal(out.slice(freshIdx + '## Unreleased'.length, nextHeadingIdx).trim(), '');
});

test('rollChangelog throws when there is no Unreleased section, or nothing in it', () => {
  assert.throws(() => rollChangelog('# Changelog\n\n## 0.1.0 — d\n- x\n', '0.2.0', '2026-09-13'), /no "## Unreleased" section/);
  assert.throws(() => rollChangelog(EMPTY, '0.2.0', '2026-09-13'), /nothing to release/);
});

test('changelogSection returns one version\'s heading and body, not neighbouring sections', () => {
  const section = changelogSection(CHANGELOG, '0.1.0');
  assert.match(section, /^## 0\.1\.0 — 2026-09-12\n- feat\(architecture\): scaffold\n$/);
  assert.doesNotMatch(section, /Unreleased/);
  assert.throws(() => changelogSection(CHANGELOG, '9.9.9'), /no CHANGELOG section for version 9\.9\.9/);
});

function tempRepo(changelog) {
  const root = scratch('release-');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@x/y', version: '0.1.0', private: true }, null, 2));
  writeFileSync(join(root, 'CHANGELOG.md'), changelog);
  return root;
}

test('bumpAll writes the version to package.json, rolls the CHANGELOG, and touches nothing else', () => {
  const root = tempRepo(CHANGELOG);
  assert.deepEqual(bumpAll(root, 'minor', { now: new Date('2026-09-13T00:00:00.000Z') }), { version: '0.2.0', date: '2026-09-13' });
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), { name: '@x/y', version: '0.2.0', private: true });
  assert.match(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), /## 0\.2\.0 — 2026-09-13\n- feat: a\n- fix: b/);
  assert.deepEqual(readdirSync(root).sort(), ['CHANGELOG.md', 'package.json']);
});

test('bumpAll with a note is the whole release in one command: the line lands in the new section', () => {
  const root = tempRepo(EMPTY);
  bumpAll(root, 'patch', { now: new Date('2026-09-13T00:00:00.000Z'), note: 'fix(demo): one line' });
  assert.match(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), /## Unreleased\n\n## 0\.1\.1 — 2026-09-13\n- fix\(demo\): one line\n\n## 0\.1\.0/);
});

test('bumpAll throws and writes nothing when there is nothing to release', () => {
  const root = tempRepo(EMPTY);
  assert.throws(() => bumpAll(root, 'patch'), /nothing to release/);
  assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, '0.1.0');
});

test('the CLI takes the changelog line wherever it stands, and refuses arguments it would otherwise drop', () => {
  const cli = (...args) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'release.mjs'), ...args], { encoding: 'utf8' });
  const root = tempRepo(EMPTY);
  const r = cli('bump', 'patch', '--root', root, 'fix(demo): after a flag', '--now', '2026-09-13');
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), /## 0\.1\.1 — 2026-09-13\n- fix\(demo\): after a flag\n/);
  for (const args of [['bump', 'patch', 'one', 'two', '--root', root], ['bump', 'huge', '--root', root], ['changelog-section', '--root', root]]) {
    const bad = cli(...args);
    assert.equal(bad.status, 1, args.join(' '));
    assert.match(bad.stderr, /usage:/);
  }
  for (const args of [['bump', 'patch', '--dry-run', '--root', root], ['bump', 'patch', 'a line', '--rot', root]]) {
    const bad = cli(...args);
    assert.equal(bad.status, 1, args.join(' '));
    assert.match(bad.stderr, /usage:/);
  }
  assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, '0.1.1', 'a refused call changes nothing');
  const dashed = cli('bump', 'patch', '--verify-only now prints reasons', '--root', root, '--now', '2026-09-14');
  assert.equal(dashed.status, 0, dashed.stderr);
  assert.match(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), /## 0\.1\.2 — 2026-09-14\n- --verify-only now prints reasons\n/, 'a line that opens with two hyphens is still the line');
});

test('package.json is the only place the version lives, and a release needs no provider tooling', () => {
  assert.equal(existsSync(join(ROOT, '.claude-plugin')), false, 'a provider manifest would be a second copy of the version');
  const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /require\('\.\/package\.json'\)\.version/);
  assert.doesNotMatch(workflow + readFileSync(join(ROOT, 'scripts', 'release.mjs'), 'utf8'), /claude|plugin/i);
});
