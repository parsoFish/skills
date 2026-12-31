// GitHub refuses a workflow file it cannot parse, and nothing in a job log says why; a required check
// that never starts wedges every pull request. So: parse every workflow here, hold the two required
// checks to the CI interface, and run the Dependabot sweep's own script against a fake `gh`.
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { protectionPayload, SECRET } from '../scripts/protect-main.mjs';

// Everything a test creates in the temp dir is removed: a leftover copy of a skill is a look-alike
// answer for a later measured run.
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));
const scratch = prefix => made[made.push(mkdtempSync(join(tmpdir(), prefix))) - 1];


const dir = fileURLToPath(new URL('../.github/workflows/', import.meta.url));
const files = readdirSync(dir).filter(f => /\.ya?ml$/.test(f));
const text = f => readFileSync(join(dir, f), 'utf8');

/** The YAML subset a workflow here may use: 2-space block maps and lists, plain or quoted scalars,
 * `[a, b]`, `{}`, `|` blocks, comments. Anything else throws: no YAML dependency, and no clever YAML. */
function parseYaml(src) {
  const lines = src.split('\n');
  const KEY = /^([\w-]+):(?: +(.*))?$/;
  const fail = (i, why) => { throw new Error(`line ${i + 1}: ${why}: ${lines[i]}`); };
  const blank = i => /^\s*(#.*)?$/.test(lines[i]);
  const indentOf = i => lines[i].search(/\S/);
  let i = 0;
  const scalar = (raw, at) => {
    const quoted = /^("(?:[^"\\]|\\.)*"|'[^']*')\s*(?:#.*)?$/.exec(raw);
    if (quoted) return quoted[1][0] === '"' ? JSON.parse(quoted[1]) : quoted[1].slice(1, -1);
    const s = raw.replace(/\s+#.*$/, '').trim();
    if (s === '{}') return {};
    if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(',').map(x => scalar(x.trim(), at));
    if (/^([&*!|>{[%@`"']|[-?]( |$))|: |:$/.test(s)) fail(at, 'unsupported scalar');
    return s === 'true' ? true : s === 'false' ? false : s === 'null' || s === '~' ? null : /^-?\d+$/.test(s) ? Number(s) : s;
  };
  const block = indent => {
    let out;
    for (; i < lines.length; ) {
      if (blank(i)) { i++; continue; }
      if (lines[i].includes('\t')) fail(i, 'tab');
      const ind = indentOf(i), s = lines[i].slice(ind);
      if (ind < indent) break;
      if (ind > indent) fail(i, 'unexpected indent');
      if (s.startsWith('- ')) {
        if (!Array.isArray(out ??= [])) fail(i, 'list item in a map');
        lines[i] = `${' '.repeat(ind + 2)}${s.slice(2)}`;
        out.push(KEY.test(s.slice(2)) ? block(ind + 2) : scalar(lines[i++].trim(), i - 1));
        continue;
      }
      const m = KEY.exec(s);
      if (!m || Array.isArray(out ??= {})) fail(i, 'expected "key: value"');
      const [, key, value] = m, at = i++;
      if (key in out) fail(at, 'duplicate key');
      if (value === '|') {
        const body = [];
        for (; i < lines.length && (!lines[i].trim() || indentOf(i) > ind); i++) body.push(lines[i].slice(ind + 2));
        out[key] = `${body.join('\n').trimEnd()}\n`;
      } else if (value !== undefined && !value.startsWith('#')) out[key] = scalar(value, at);
      else {
        while (i < lines.length && blank(i)) i++;
        out[key] = i < lines.length && indentOf(i) > ind ? block(ind + 2) : null;
      }
    }
    return out;
  };
  const doc = block(0);
  if (i < lines.length) fail(i, 'unparsed');
  return doc;
}

const parsed = Object.fromEntries(files.map(f => [f, parseYaml(text(f))]));
const steps = job => job.steps.map(s => s.run ?? s.uses);

test('every workflow parses and has triggers, permissions, and jobs that run somewhere', () => {
  assert.ok(files.length > 0);
  assert.equal(parseYaml(readFileSync(join(dir, '..', 'dependabot.yml'), 'utf8')).version, 2, 'a broken dependabot.yml stops updates without a word');
  for (const [f, w] of Object.entries(parsed)) {
    assert.ok(w.on && w.permissions && w.jobs, `${f}: needs on, permissions and jobs at the top level`);
    assert.ok(!('pull_request_target' in w.on) && !('workflow_run' in w.on), `${f}: runs with secrets on a pull request's say-so`);
    for (const [name, job] of Object.entries(w.jobs)) assert.ok(job['runs-on'] && job.steps.length, `${f}: ${name}`);
  }
});

test('every action is pinned to a full commit SHA with its version beside it', () => {
  for (const f of files) {
    for (const line of text(f).split('\n').filter(l => /^\s*(- )?uses:/.test(l))) {
      assert.match(line, /uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${f}: ${line.trim()}`);
    }
  }
});

test('the required checks are ci.yml jobs that always start and run the CI interface', () => {
  const ci = parsed['ci.yml'], required = protectionPayload().required_status_checks.contexts;
  assert.deepEqual(Object.keys(ci.jobs).sort(), [...required].sort(), 'a job that is not required is weight; a required one that is missing wedges every PR');
  assert.deepEqual(ci.on, { pull_request: null }, 'no branch or path filter: a filtered-out required check stays pending forever');
  assert.deepEqual(ci.permissions, { contents: 'read' });
  for (const name of required) assert.ok(!('if' in ci.jobs[name]), `${name} has a job-level if`);
  assert.ok(steps(ci.jobs.deterministic).includes('npm run check'));
  assert.ok(steps(ci.jobs.attested).includes('node scripts/attest.mjs verify --base origin/${{ github.base_ref }}'));
  assert.equal(ci.jobs.attested.steps[0].with['fetch-depth'], 0, 'verify needs the base branch history');
  assert.doesNotMatch(text('ci.yml'), /secrets\./);
});

// --- the Dependabot sweep ---------------------------------------------------------------------

const SWEEP = 'dependabot-merge.yml';
const sweep = () => parsed[SWEEP].jobs.sweep;

test('the sweep runs for this repository only, reads with the default token and never overrides', () => {
  const w = parsed[SWEEP], src = text(SWEEP);
  assert.deepEqual(Object.keys(w.on).sort(), ['schedule', 'workflow_dispatch'], 'a run Dependabot starts gets a read-only token and no secrets');
  const [minute] = w.on.schedule[0].cron.split(' ');
  assert.ok(!['0', '30'].includes(minute), 'the start of the hour is when GitHub delays scheduled runs');
  for (const [scope, level] of Object.entries(w.permissions)) assert.equal(level, 'read', `permissions.${scope}`);
  assert.doesNotMatch(src, /uses:/, 'nothing third-party runs beside the token');
  assert.equal(src.match(/secrets\.\w+/g).join(), `secrets.${SECRET}`, 'the one secret, under the name protect-main.mjs sets');
  assert.equal(sweep().env.GH_TOKEN, '${{ github.token }}');
  assert.doesNotMatch(src, /--admin|gh pr merge|deterministic|attested/, 'the required checks are read from main, never listed here');
});

const hasTools = ['bash', 'jq'].every(t => spawnSync(t, ['--version']).status === 0);
const R = 'repos/o/r', ago = days => new Date(Date.now() - days * 86400e3).toISOString().replace(/\.\d+Z/, 'Z');
const run = (name, conclusion = 'success', slug = 'github-actions') => ({ name, conclusion, app: { slug } });
const GREEN = [run('deterministic'), run('attested')], BOT = [['dependabot[bot]', 'web-flow', true]];

/** A fake repository. `prs` is [{n, by, state, age, runs, commits, asked}], each defaulting to a green, day-old
 * Dependabot pull request; `broken` is a read that fails, `refuse` a pull request GitHub will not merge. */
function sweepOn(prs, { contexts = ['deterministic', 'attested'], broken, refuse, token = 'PAT' } = {}) {
  const api = { [`${R}/branches/main`]: { protection: { required_status_checks: { contexts } } }, [`${R}/pulls`]: [] };
  for (const { n, by = 'dependabot[bot]', state = 'clean', age = 1, runs = GREEN, commits = BOT, asked = false } of prs) {
    api[`${R}/pulls`].push({ number: n, user: { login: by } });
    api[`${R}/pulls/${n}`] = { head: { sha: `sha${n}` }, mergeable_state: state, created_at: ago(age) };
    api[`${R}/pulls/${n}/commits`] = commits.map(([author, committer, verified]) => ({ author: { login: author }, committer: { login: committer }, commit: { verification: { verified } } }));
    api[`${R}/commits/sha${n}/check-runs`] = { check_runs: runs };
    api[`${R}/commits/sha${n}`] = { commit: { committer: { date: 'PUSHED' } } };
    api[`${R}/issues/${n}/comments`] = asked ? [{ body: '@dependabot rebase' }] : [];
  }
  delete api[broken];
  const tmp = scratch('sweep-'), log = join(tmp, 'log');
  // `gh api <path> [-X PUT] [-f k=v]...`: every call is logged with its token; a read prints the canned JSON.
  writeFileSync(join(tmp, 'gh'), `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(3), path = a[0].split('?')[0], api = ${JSON.stringify(api)};
fs.appendFileSync(${JSON.stringify(log)}, [process.env.GH_TOKEN, ...a].join(' ') + '\\n');
if (a.includes('-f')) process.exit(process.env.GH_TOKEN && path !== ${JSON.stringify(`${R}/pulls/${refuse}/merge`)} ? 0 : 1);
if (!(path in api)) process.exit(1);
console.log(JSON.stringify(api[path]));
`, { mode: 0o755 });
  writeFileSync(join(tmp, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
  const env = { PATH: `${tmp}:${process.env.PATH}`, GH_TOKEN: 'READ', WRITE_TOKEN: token, R };
  const r = spawnSync('bash', ['-e', '-c', sweep().steps[0].run], { env, encoding: 'utf8' });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return { status: r.status, out: r.stdout + r.stderr, writes: calls.filter(c => !c.startsWith('READ ')), reads: calls.filter(c => c.startsWith('READ ')).map(c => c.slice(5)) };
}
const merge = n => `PAT ${R}/pulls/${n}/merge -X PUT -f merge_method=squash -f sha=sha${n} --silent`;
const rebase = n => `PAT ${R}/issues/${n}/comments -f body=@dependabot rebase --silent`;
const sweepTest = (name, fn) => test(`sweep: ${name}`, { skip: !hasTools && 'needs bash and jq' }, fn);

sweepTest('a green Dependabot pull request is squash-merged at the commit that was checked', () => {
  const r = sweepOn([{ n: 7 }]);
  assert.deepEqual([r.status, r.out, r.writes], [0, 'merged #7\n', [merge(7)]]);
  assert.deepEqual(r.reads, ['branches/main', 'pulls?base=main&sort=created&direction=asc&per_page=100', 'pulls/7', 'pulls/7/commits?per_page=100', 'commits/sha7/check-runs?per_page=100'].map(p => `${R}/${p}`)); // a default page is 30: commit 31 would go unchecked
});

sweepTest('nothing merges unless every required check succeeded, as a GitHub Actions check', () => {
  for (const runs of [[], [run('deterministic')], [run('deterministic'), run('attested', 'failure')], [run('deterministic'), run('attested', 'skipped')],
    [run('deterministic'), run('attested', null)], [...GREEN, run('attested', 'failure')], [run('deterministic'), run('attested', 'success', 'someone-else')]]) {
    assert.deepEqual(sweepOn([{ n: 7, runs }]).writes, [], JSON.stringify(runs));
  }
});

sweepTest('a main that requires no checks stops the run instead of merging on "no checks reported"', () => {
  const r = sweepOn([{ n: 7 }], { contexts: [] });
  assert.deepEqual([r.status, r.writes], [1, []]);
});

sweepTest('only Dependabot is merged: not a person, and not a commit someone else made, signed or authored', () => {
  assert.deepEqual(sweepOn([{ n: 7, by: 'someone' }, { n: 8, by: 'someone', state: 'behind' }]).writes, []);
  for (const other of [['someone', 'web-flow', true], ['dependabot[bot]', 'someone', true], ['dependabot[bot]', 'web-flow', false]]) {
    assert.deepEqual(sweepOn([{ n: 7, commits: [...BOT, other] }]).writes, [], other.join());
  }
});

sweepTest('a pull request that is behind or conflicted gets one rebase request per head commit', () => {
  for (const state of ['behind', 'dirty']) {
    const r = sweepOn([{ n: 7, state }]);
    assert.deepEqual(r.writes, [rebase(7)]);
    assert.ok(r.reads.includes(`${R}/issues/7/comments?since=PUSHED&per_page=100`), 'only a request made after the head commit counts');
    assert.deepEqual(sweepOn([{ n: 7, state, asked: true }]).writes, []);
  }
});

sweepTest('pending or failing pull requests are left alone, silently', () => {
  for (const state of ['blocked', 'unstable', 'draft']) {
    const { status, out, writes } = sweepOn([{ n: 7, state }]);
    assert.deepEqual([status, out, writes], [0, '', []], state);
  }
  const r = sweepOn([{ n: 7, state: 'unknown' }]);
  assert.deepEqual([r.status, r.out, r.writes, r.reads.filter(p => p === `${R}/pulls/7`).length], [0, '', [], 3], 'asked three times while GitHub computes, then left for tomorrow');
});

sweepTest('one merge per run: the next pull request is behind the moment the first lands', () => {
  assert.deepEqual(sweepOn([{ n: 7 }, { n: 8 }, { n: 9, state: 'behind' }]).writes, [merge(7), rebase(9)]);
});

sweepTest('a refused merge is reported, by number, and the next pull request still gets its turn', () => {
  const r = sweepOn([{ n: 7 }, { n: 8 }], { refuse: 7 });
  assert.deepEqual([r.status, r.writes], [1, [merge(7), merge(8)]]);
  assert.match(r.out, /refused to merge: #7$/m);
  assert.equal(sweepOn([{ n: 7 }], { token: '' }).status, 1, 'no token, no silence');
});

sweepTest('a Dependabot pull request still open after a week fails the run, by number, after the work is done', () => {
  const r = sweepOn([{ n: 6, state: 'blocked', age: 8 }, { n: 7, state: 'behind', age: 8 }, { n: 8 }]);
  assert.deepEqual([r.status, r.writes], [1, [rebase(7), merge(8)]]);
  assert.match(r.out, /open for over 7 days: #6 #7$/m);
  assert.equal(sweepOn([{ n: 7, age: 8 }]).status, 0, 'merging it is the cure');
});

sweepTest('a failed read fails the run: it is never taken for "nothing to do", "not green" or "not asked"', () => {
  for (const broken of ['branches/main', 'pulls', 'pulls/7', 'pulls/7/commits', 'commits/sha7/check-runs', 'commits/sha8', 'issues/8/comments']) {
    const r = sweepOn([{ n: 7 }, { n: 8, state: 'behind' }], { broken: `${R}/${broken}` });
    assert.deepEqual([r.status === 0, r.writes.filter(w => w !== merge(7))], [false, []], broken);
  }
});
