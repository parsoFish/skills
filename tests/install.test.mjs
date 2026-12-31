// The proof behind "installable in one command, with no reference other than this repository":
// the open `skills` CLI (github.com/vercel-labs/skills, pinned in tools.json) installs skills/ and
// nothing else to where each agent reads skills. SKILLS_SOURCE is what gets installed: unset, this
// checkout (every PR); `owner/repo`, the published repository (release.yml, on every push to main).
// npx needs the npm registry once. Without it this file skips with a message saying the install is
// unproven; in CI that is a failure, because an unproven install must never look green there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Everything a test creates in the temp dir is removed: a leftover copy of a skill is a look-alike
// answer for a later measured run.
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));
const scratch = prefix => made[made.push(mkdtempSync(join(tmpdir(), prefix))) - 1];


const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.env.SKILLS_SOURCE || ROOT;
const PIN = JSON.parse(readFileSync(join(ROOT, 'tools.json'), 'utf8')).skills;
const SKILLS = readdirSync(join(ROOT, 'skills')).filter(d => statSync(join(ROOT, 'skills', d)).isDirectory()).sort();
const NPM_CACHE = spawnSync('npm', ['config', 'get', 'cache'], { encoding: 'utf8' }).stdout.trim();
// Only what reaching the network takes. The host's other variables stay out: the CLI installs for
// the agent it detects itself running under, and this proof must not depend on who runs it.
const NET_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|TMPDIR|.*_proxy|.*_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|GIT_SSL_CAINFO)$/.test(k)));

/** Run the pinned CLI in `cwd` with `home` as the user's home directory. */
function skills(home, cwd, ...args) {
  const env = { ...NET_ENV, HOME: home, DISABLE_TELEMETRY: '1', npm_config_cache: NPM_CACHE, npm_config_prefer_offline: 'true', npm_config_update_notifier: 'false' };
  const r = spawnSync('npx', ['-y', `skills@${PIN}`, ...args], { cwd, env, encoding: 'utf8', timeout: 240_000 });
  return { status: r.status, stdout: r.stdout, out: `${r.stdout}${r.stderr}` };
}
/** A fresh machine: a home directory holding the given agents' config dirs, and an empty project. */
function machine(...agentDirs) {
  const home = scratch('home-'), project = scratch('project-');
  for (const d of agentDirs) mkdirSync(join(home, d));
  return { home, project };
}
/** relative path -> content hash, for every file under dir (symlinks followed). */
function tree(dir, base = dir, out = {}) {
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) tree(p, base, out);
    else out[p.slice(base.length + 1)] = createHash('sha256').update(readFileSync(p)).digest('hex');
  }
  return out;
}
const names = dir => readdirSync(dir).sort();

const probe = skills(tmpdir(), tmpdir(), '--version');
const unproven = probe.status === 0 ? false : `skills@${PIN} could not be fetched with npx (offline?), so the one-command install is NOT proven by this run`;
if (unproven && process.env.CI) throw new Error(`${unproven}:\n${probe.out}`);
const opts = { skip: unproven };

test('a project install for two agents lands every skill byte for byte, and nothing but skills', opts, () => {
  const { home, project } = machine();
  const r = skills(home, project, 'add', SOURCE, '--agent', 'claude-code', '--agent', 'codex', '--yes');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(names(project), ['.agents', '.claude', 'skills-lock.json']);
  // codex reads .agents/skills (the cross-agent directory); claude-code reads .claude/skills
  for (const dir of ['.agents/skills', '.claude/skills']) {
    assert.deepEqual(names(join(project, dir)), SKILLS, `${dir} must hold exactly skills/*; anything else is harness leaking into a stranger's install`);
    for (const s of SKILLS) assert.deepEqual(tree(join(project, dir, s)), tree(join(ROOT, 'skills', s)), `${dir}/${s}`);
  }
  assert.deepEqual(names(home), [], 'a project install writes nothing to the home directory');
});

test('the one-liner (--global --yes) installs every skill for every agent the machine has; list and update see them', opts, () => {
  const { home, project } = machine('.claude', '.codex');
  const r = skills(home, project, 'add', SOURCE, '--global', '--yes');
  assert.equal(r.status, 0, r.out);
  for (const dir of ['.agents/skills', '.claude/skills']) assert.deepEqual(names(join(home, dir)), SKILLS, `~/${dir}`);
  assert.deepEqual(names(project), [], 'a global install writes nothing to the project');
  const listed = JSON.parse(skills(home, project, 'list', '--global', '--json').stdout);
  assert.deepEqual(listed.map(s => s.name).sort(), SKILLS);
  for (const s of listed) assert.deepEqual(s.agentIds, ['claude-code', 'codex'], s.name);
  const installed = tree(join(home, '.agents/skills'));
  const update = skills(home, project, 'update', '--global', '--yes', '--discover');
  assert.equal(update.status, 0, update.out);
  assert.deepEqual(tree(join(home, '.agents/skills')), installed, 'updating right after installing changes nothing');
});

test('--skill installs one skill and only that one', opts, () => {
  const { home, project } = machine();
  const r = skills(home, project, 'add', SOURCE, '--skill', SKILLS[0], '--agent', 'codex', '--yes');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(names(join(project, '.agents/skills')), [SKILLS[0]]);
});

test('one update command brings an installed machine a changed skill and a newly added one', opts, () => {
  const { home, project } = machine();
  const upstream = scratch('upstream-');
  const commit = message => { for (const args of [['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', message]]) assert.equal(spawnSync('git', args, { cwd: upstream }).status, 0, `git ${args[0]}`); };
  cpSync(join(ROOT, 'skills'), join(upstream, 'skills'), { recursive: true });
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: upstream });
  commit('first');
  const add = skills(home, project, 'add', `file://${upstream}`, '--agent', 'codex', '--yes');
  assert.equal(add.status, 0, add.out);
  appendFileSync(join(upstream, 'skills', SKILLS[0], 'SKILL.md'), '\nchanged upstream\n');
  mkdirSync(join(upstream, 'skills', 'added-later'));
  writeFileSync(join(upstream, 'skills', 'added-later', 'SKILL.md'), '---\nname: added-later\ndescription: Added upstream. Use when testing updates.\n---\n# Added later\n');
  commit('second');
  const update = skills(home, project, 'update', '--project', '--yes', '--discover');
  assert.equal(update.status, 0, update.out);
  assert.match(readFileSync(join(project, '.agents/skills', SKILLS[0], 'SKILL.md'), 'utf8'), /changed upstream/);
  assert.deepEqual(names(join(project, '.agents/skills')), [...SKILLS, 'added-later'].sort());
});
