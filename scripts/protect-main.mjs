#!/usr/bin/env node
// Every GitHub setting this repository depends on, applied by one command and never unattended:
// main's protection, how pull requests merge, and the token the Dependabot sweep writes with.
//   node scripts/protect-main.mjs             apply; asks for the token only when the secret is missing
//   node scripts/protect-main.mjs --dry-run   print what would be applied, change nothing
//   node scripts/protect-main.mjs --check     compare GitHub with it, exit 1 on any difference
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** PUT repos/{repo}/branches/main/protection. `restrictions` is required by the API even when null. */
export function protectionPayload({ contexts = ['deterministic', 'attested'] } = {}) {
  return {
    required_status_checks: { strict: true, contexts: [...contexts] },
    enforce_admins: false,
    required_pull_request_reviews: null,
    restrictions: null,
    allow_force_pushes: false,
    allow_deletions: false,
    required_linear_history: true,
    required_conversation_resolution: true,
  };
}

/** PATCH repos/{repo}. Auto-merge lets `gh pr merge --auto --squash` merge a pull request once it is green. */
export const REPO_SETTINGS = {
  allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false,
  delete_branch_on_merge: true, allow_auto_merge: true,
};

/** The Actions secret .github/workflows/dependabot-merge.yml merges and comments with, and the page that
 * creates it: a fine-grained token of the owner's (Dependabot obeys commands only from a person with push
 * access). Workflows, because every pull request it merges edits a workflow file. */
export const SECRET = 'DEPENDABOT_TOKEN';
export const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?name=dependabot-merge'
  + '&description=Merges+and+rebases+Dependabot+pull+requests.+Select+only+this+repository.'
  + '&expires_in=none&contents=write&pull_requests=write&workflows=write';

/** "owner/repo" out of a GitHub remote URL (https or ssh, with or without .git). */
export function parseOwnerRepo(remoteUrl) {
  const m = /github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(remoteUrl ?? '');
  if (!m) throw new Error(`cannot parse owner/repo from remote "${remoteUrl}"`);
  return m[1];
}

/** One line per setting where what GitHub has differs from what is wanted. GET wraps a flag as
 * {enabled}, omits what is off, and lists contexts in its own order; extra keys are GitHub's business. */
export function diff(desired, current) {
  const have = (want, got) => (typeof want === 'boolean' ? (got?.enabled ?? got) === true
    : want?.contexts ? { strict: got?.strict === true, contexts: [...got?.contexts ?? []].sort() }
    : got ?? null);
  const show = v => JSON.stringify(v?.contexts ? { ...v, contexts: [...v.contexts].sort() } : v);
  return Object.entries(desired).map(([key, want]) => [key, show(have(want, current?.[key])), show(want)])
    .filter(([, got, want]) => got !== want).map(([key, got, want]) => `${key}: ${got} -> ${want}`);
}

function main([mode, ...rest]) {
  if (rest.length || ![undefined, '--dry-run', '--check'].includes(mode)) throw new Error('usage: node scripts/protect-main.mjs [--dry-run | --check]');
  const run = (cmd, args, input) => execFileSync(cmd, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
  const repo = parseOwnerRepo(run('git', ['remote', 'get-url', 'origin']).trim());
  const protection = `repos/${repo}/branches/main/protection`, desired = protectionPayload();
  if (mode === '--dry-run') return console.log(JSON.stringify({ [protection]: desired, [`repos/${repo}`]: REPO_SETTINGS, secret: SECRET }, null, 2));
  const hasSecret = () => run('gh', ['secret', 'list', '-R', repo, '--json', 'name', '--jq', '.[].name']).split('\n').includes(SECRET);
  if (mode === '--check') {
    const diffs = [...diff(desired, JSON.parse(run('gh', ['api', protection]))), ...diff(REPO_SETTINGS, JSON.parse(run('gh', ['api', `repos/${repo}`])))];
    if (!hasSecret()) diffs.push(`secret ${SECRET}: missing -> set`);
    if (diffs.length) throw new Error(`${repo} differs:\n${diffs.map(d => `  - ${d}`).join('\n')}`);
    return console.log(`protect-main: ${repo} matches`);
  }
  run('gh', ['api', '-X', 'PUT', protection, '--input', '-'], JSON.stringify(desired));
  run('gh', ['api', '-X', 'PATCH', `repos/${repo}`, '--input', '-'], JSON.stringify(REPO_SETTINGS));
  if (!hasSecret()) {
    console.log(`Create the token here, limited to ${repo}, then paste it below:\n  ${TOKEN_URL}`);
    execFileSync('gh', ['secret', 'set', SECRET, '-R', repo], { stdio: 'inherit' });
  }
  console.log(`protect-main: applied to ${repo}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try { main(process.argv.slice(2)); } catch (err) { console.error(`protect-main: ${err.message}`); process.exitCode = 1; }
}
