import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { protectionPayload, REPO_SETTINGS, SECRET, TOKEN_URL, parseOwnerRepo, diff } from '../scripts/protect-main.mjs';

// Everything a test creates in the temp dir is removed: a leftover copy of a skill is a look-alike
// answer for a later measured run.
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));
const scratch = prefix => made[made.push(mkdtempSync(join(tmpdir(), prefix))) - 1];


/** What GET .../branches/main/protection answers for a branch that already matches. */
const live = () => ({
  required_status_checks: { strict: true, contexts: ['attested', 'deterministic'] },
  enforce_admins: { enabled: false },
  required_pull_request_reviews: null,
  allow_force_pushes: { enabled: false },
  allow_deletions: { enabled: false },
  required_linear_history: { enabled: true },
  required_conversation_resolution: { enabled: true },
});

test('main requires the two CI checks on an up-to-date branch, linear history, and no reviews', () => {
  assert.deepEqual(protectionPayload(), {
    required_status_checks: { strict: true, contexts: ['deterministic', 'attested'] },
    enforce_admins: false,
    required_pull_request_reviews: null,
    restrictions: null,
    allow_force_pushes: false,
    allow_deletions: false,
    required_linear_history: true,
    required_conversation_resolution: true,
  });
});

test('pull requests squash, clean up after themselves, and may merge themselves once green', () => {
  assert.deepEqual(REPO_SETTINGS, {
    allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false,
    delete_branch_on_merge: true, allow_auto_merge: true,
  });
});

test('the sweep token is asked for with exactly the permissions its two writes need, and no expiry', () => {
  assert.equal(SECRET, 'DEPENDABOT_TOKEN');
  const url = new URL(TOKEN_URL);
  assert.equal(url.origin + url.pathname, 'https://github.com/settings/personal-access-tokens/new');
  const { name, description, ...asked } = Object.fromEntries(url.searchParams);
  assert.deepEqual(asked, { expires_in: 'none', contents: 'write', pull_requests: 'write', workflows: 'write' });
  assert.ok(name.length <= 40 && description);
});

test('parseOwnerRepo reads https and ssh remotes, and refuses anything else', () => {
  for (const url of ['https://github.com/o/r', 'https://github.com/o/r.git', 'git@github.com:o/r.git']) assert.equal(parseOwnerRepo(url), 'o/r');
  assert.throws(() => parseOwnerRepo('not a url'), /cannot parse/);
  assert.throws(() => parseOwnerRepo(undefined), /cannot parse/);
});

test('diff is empty when GitHub already matches, whatever shape or order it answers in', () => {
  assert.deepEqual(diff(protectionPayload(), live()), []);
  assert.deepEqual(diff(REPO_SETTINGS, { ...REPO_SETTINGS, name: 'r', allow_update_branch: false }), []);
});

test('diff names every setting that is wrong, and only those', () => {
  const wrong = {
    ...live(),
    required_status_checks: { strict: false, contexts: ['deterministic'] },
    enforce_admins: { enabled: true },
    required_pull_request_reviews: { required_approving_review_count: 1 },
    required_linear_history: undefined,
  };
  assert.deepEqual(diff(protectionPayload(), wrong).map(d => d.split(':')[0]),
    ['required_status_checks', 'enforce_admins', 'required_pull_request_reviews', 'required_linear_history']);
  assert.deepEqual(diff(REPO_SETTINGS, { ...REPO_SETTINGS, allow_auto_merge: false }), ['allow_auto_merge: false -> true']);
  assert.equal(diff(protectionPayload(), {}).length, 3, 'an unprotected branch differs in every setting that is on');
});

test('a mistyped argument changes nothing: only a bare invocation applies', () => {
  const bin = scratch('protect-'), called = join(bin, 'called');
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ntouch ${called}\n`, { mode: 0o755 }); // stands in for gh, so nothing can reach GitHub
  const script = fileURLToPath(new URL('../scripts/protect-main.mjs', import.meta.url));
  for (const args of [['--chek'], ['--help'], ['--check', 'extra']]) {
    const r = spawnSync(process.execPath, [script, ...args], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /usage:/);
  }
  assert.ok(!existsSync(called), 'gh was run');
});
