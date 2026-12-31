#!/usr/bin/env node
// Release: bump the version in package.json (the only place it lives), roll the CHANGELOG's
// "## Unreleased" section into a dated one, and print a version's CHANGELOG section for release
// notes. Pushing the bump to main makes .github/workflows/release.yml tag vX.Y.Z and publish the
// GitHub release. Pure functions do the transforms; bumpAll and main touch disk.
// Usage:
//   node scripts/release.mjs bump <patch|minor|major> ["changelog line"] [--now <ISO date>] [--root <dir>]
//   node scripts/release.mjs changelog-section <version> [--root <dir>]
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UNRELEASED_RE = /^##[ \t]+Unreleased[ \t]*$/im;

/** Pure: "1.2.3" + "minor" -> "1.3.0". Throws on an unparsable version or an unknown level. */
export function bumpVersion(version, level) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '');
  if (!m) throw new Error(`release: not a semver version: "${version}"`);
  let [major, minor, patch] = m.slice(1).map(Number);
  if (level === 'major') { major += 1; minor = 0; patch = 0; }
  else if (level === 'minor') { minor += 1; patch = 0; }
  else if (level === 'patch') { patch += 1; }
  else throw new Error(`release: unknown bump level "${level}" (use patch, minor or major)`);
  return `${major}.${minor}.${patch}`;
}

/** Pure: a Date as YYYY-MM-DD. */
export function isoDate(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** Pure: one more line at the top of the "## Unreleased" section. */
export function addUnreleased(changelog, line) {
  const heading = UNRELEASED_RE.exec(changelog);
  if (!heading) throw new Error('release: CHANGELOG.md has no "## Unreleased" section');
  const at = heading.index + heading[0].length;
  return `${changelog.slice(0, at)}\n- ${line.replace(/^-\s+/, '')}${changelog.slice(at)}`;
}

/**
 * Pure: move the "## Unreleased" section to a dated "## X.Y.Z — <date>" heading right below it,
 * leaving a fresh, empty "## Unreleased" in place. Throws if there is no Unreleased section, or
 * it has nothing in it — bumping with nothing to release is a mistake, not a no-op.
 */
export function rollChangelog(changelog, version, date) {
  const heading = UNRELEASED_RE.exec(changelog);
  if (!heading) throw new Error('release: CHANGELOG.md has no "## Unreleased" section');
  const afterHeading = heading.index + heading[0].length;
  const next = /^##[ \t]+/m.exec(changelog.slice(afterHeading));
  const sectionEnd = next ? afterHeading + next.index : changelog.length;
  const body = changelog.slice(afterHeading, sectionEnd).replace(/^\n+/, '').replace(/\n+$/, '\n');
  if (!body.trim()) throw new Error('release: "## Unreleased" section is empty — nothing to release');
  const rebuilt = `${changelog.slice(0, heading.index)}## Unreleased\n\n## ${version} — ${date}\n${body}\n${changelog.slice(sectionEnd)}`;
  return rebuilt.replace(/\n{3,}/g, '\n\n');
}

/** Pure: the full text of one version's CHANGELOG section (its heading plus body). Throws if absent. */
export function changelogSection(changelog, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const heading = new RegExp(`^##[ \\t]+${escaped}\\b.*$`, 'm').exec(changelog);
  if (!heading) throw new Error(`release: no CHANGELOG section for version ${version}`);
  const afterHeading = heading.index + heading[0].length;
  const next = /^##[ \t]+/m.exec(changelog.slice(afterHeading));
  const end = next ? afterHeading + next.index : changelog.length;
  return changelog.slice(heading.index, end).trim() + '\n';
}

/** package.json's version and the CHANGELOG move together, or (on a throw) not at all. `note`
 * adds the release's changelog line first, so one command is the whole release. */
export function bumpAll(root, level, { now = new Date(), note } = {}) {
  const packagePath = join(root, 'package.json'), changelogPath = join(root, 'CHANGELOG.md');
  const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  const version = bumpVersion(pkg.version, level), date = isoDate(now);
  const changelog = readFileSync(changelogPath, 'utf8');
  const rolled = rollChangelog(note ? addUnreleased(changelog, note) : changelog, version, date);
  writeFileSync(packagePath, JSON.stringify({ ...pkg, version }, null, 2) + '\n');
  writeFileSync(changelogPath, rolled);
  return { version, date };
}

function main() {
  const flags = {}, positional = [];
  const args = process.argv.slice(2);
  // --root and --now are the flags; any other single word that opens with -- is a mistake, and a
  // phrase that does is the changelog line.
  let unknown = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--root' || args[i] === '--now') flags[args[i]] = args[++i];
    else if (/^--\S*$/.test(args[i])) unknown = true;
    else positional.push(args[i]);
  }
  const root = flags['--root'] ?? ROOT;
  const [cmd, arg, note, ...rest] = unknown ? [] : positional;
  try {
    if (cmd === 'bump' && ['patch', 'minor', 'major'].includes(arg) && !rest.length) {
      const { version, date } = bumpAll(root, arg, { now: flags['--now'] ? new Date(flags['--now']) : new Date(), note });
      console.log(`release: bumped to ${version} (${date})`);
    } else if (cmd === 'changelog-section' && arg && !note) {
      process.stdout.write(changelogSection(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), arg));
    } else {
      console.error('release: usage:\n  node scripts/release.mjs bump <patch|minor|major> ["changelog line"] [--now <ISO date>]\n  node scripts/release.mjs changelog-section <version>');
      process.exit(1);
    }
  } catch (err) { console.error(err.message); process.exit(1); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) main();
