#!/usr/bin/env node
// Attestation: is every eval case of every skill backed by passing evidence, measured on the
// primary agent and model against exactly the content now in the tree?
// Evidence lives in evals/attest/<skill>.json: one entry per (agent/model, case), carrying the
// content key it was measured against — a digest over the git blob hashes of the skill, the case
// and the runner that measured it. Verifying recomputes the keys from the working tree (the same
// bytes as a fresh checkout) and re-applies gate.config.json's thresholds to the recorded numbers:
// no model, no API key, no network. docs/gate-runbook.md has one row per failure reason.
// Usage: node scripts/attest.mjs verify [--base <ref>]
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCase } from '../skills/eval-authoring/scripts/run-eval.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = 'skills/eval-authoring/scripts/';

function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, input });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout || '').trim()}`);
  return r.stdout;
}
const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback);

/** gate.config.json, validated: no threshold or model is ever defaulted in code. */
export function loadConfig(root) {
  const cfg = readJson(join(root, 'gate.config.json'), null);
  if (!cfg) throw new Error('gate.config.json is missing');
  const missing = ['threshold', 'minDelta', 'maxCostUsd', 'jobs', 'judgeModel', 'matrix'].filter(k => cfg[k] === undefined);
  if (missing.length) throw new Error(`gate.config.json is missing: ${missing.join(', ')}`);
  if (cfg.matrix.filter(m => m.primary).length !== 1) throw new Error('gate.config.json matrix needs exactly one entry marked primary');
  return cfg;
}
export const primary = cfg => cfg.matrix.find(m => m.primary);
export const entryId = e => `${e.agent}/${e.model}`;

/** The first of `base`, origin/main and main that is a commit here, as its merge base with HEAD. */
function forkPoint(root, base = 'origin/main') {
  const resolves = ref => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: root }).status === 0;
  const ref = [base, 'origin/main', 'main'].find(resolves);
  return ref ? git(root, ['merge-base', ref, 'HEAD']).trim() : null;
}

/** The config a change is judged by. A change cannot relax its own pass rule: where the base commit
 * has thresholds and a primary model, the higher threshold and the base's primary apply. A lower
 * threshold or another primary takes effect once it is merged, in a change of its own. */
export function strictest(root, cfg, base) {
  const from = forkPoint(root, base), was = from && spawnSync('git', ['show', `${from}:gate.config.json`], { cwd: root, encoding: 'utf8' });
  let old; try { old = JSON.parse(was.stdout); } catch { return cfg; }
  const higher = k => (typeof old[k] === 'number' && old[k] > cfg[k] ? old[k] : cfg[k]);
  const first = Array.isArray(old.matrix) ? old.matrix.filter(m => m.primary) : [];
  if (first.length !== 1 || entryId(first[0]) === entryId(primary(cfg))) return { ...cfg, threshold: higher('threshold'), minDelta: higher('minDelta') };
  const rest = cfg.matrix.filter(m => entryId(m) !== entryId(first[0])).map(({ primary: _, ...m }) => m);
  return { ...cfg, threshold: higher('threshold'), minDelta: higher('minDelta'), matrix: [first[0], ...rest] };
}

const dirs = path => (existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort() : []);
export const skills = root => dirs(join(root, 'skills')).filter(s => existsSync(join(root, 'skills', s, 'SKILL.md')));
export const cases = (root, skill) => dirs(join(root, 'evals', skill)).filter(c => existsSync(join(root, 'evals', skill, c, 'prompt.md')));

/** [path, git blob hash] of every file under skills/ and evals/ as it is in the working tree:
 * tracked or not, never ignored. Committing the tree unchanged yields the same hashes. */
export function snapshot(root) {
  const paths = [...new Set(git(root, ['ls-files', '-coz', '--exclude-standard', '--', 'skills', 'evals']).split('\0'))].filter(p => p && existsSync(join(root, p))).sort();
  const hashes = paths.length ? git(root, ['hash-object', '--stdin-paths'], paths.join('\n') + '\n').trim().split('\n') : [];
  return paths.map((p, i) => [p, hashes[i]]);
}

/** What a case's evidence depends on: the skill, the case, and the runner (never its tests). */
export function caseKey(snap, skill, kase) {
  const mine = p => p.startsWith(`skills/${skill}/`) || p.startsWith(`evals/${skill}/${kase}/`) || (p.startsWith(RUNNER) && p.endsWith('.mjs') && !p.endsWith('.test.mjs'));
  return createHash('sha256').update(snap.filter(([p]) => mine(p)).map(([p, h]) => `${h} ${p}`).join('\n')).digest('hex');
}

const evidencePath = (root, skill) => join(root, 'evals', 'attest', `${skill}.json`);
export const readEvidence = (root, skill) => readJson(evidencePath(root, skill), {});
export function writeEvidence(root, skill, data) {
  mkdirSync(dirname(evidencePath(root, skill)), { recursive: true });
  const sorted = Object.fromEntries(Object.keys(data).sort().map(id => [id, Object.fromEntries(Object.keys(data[id]).sort().map(c => [c, data[id][c]]))]));
  writeFileSync(evidencePath(root, skill), JSON.stringify(sorted, null, 1) + '\n');
}

/** The one pass rule, applied to a recorded result with today's thresholds. */
export function verdict(e, cfg) {
  const fail = why => ({ ok: false, why });
  if (e.errors?.length) return fail(`a run errored: ${e.errors[0]}`);
  if (e.nearMiss) return e.score === 1 ? { ok: true, why: '' } : fail(`near-miss score ${e.score} < 1: the skill loaded on a request it must leave alone, or the request was not served`);
  if (!(typeof e.score === 'number' && e.score >= cfg.threshold)) return fail(`score ${e.score} < ${cfg.threshold}`);
  if (!(typeof e.delta === 'number' && e.delta >= cfg.minDelta)) return fail(`delta ${e.delta} < ${cfg.minDelta}`);
  if (e.fired !== true) return fail('the skill did not load, so the delta is not its doing');
  return { ok: true, why: '' };
}

/** How a record contradicts its case or its own grader rows, or null. No key signs evidence, so
 * this is what stands between an edited headline number and a pass: the kind of case comes from
 * the case, and score, without and delta must be what the rows add up to. */
export function mismatch(e, c) {
  if (e.errors?.length) return null; // fails by the pass rule; its rows may be incomplete
  if (e.nearMiss !== c.nearMiss) return `recorded as ${e.nearMiss ? 'a near-miss' : 'an outcome'} case`;
  if (String(e.graders?.map(g => g.name)) !== String(c.graders.map(g => g.name))) return 'its grader rows are not the case\'s graders';
  const scored = c.graders.map((g, i) => [g.weight, e.graders[i]]).filter((_, i) => c.graders[i].type !== 'fired');
  const total = scored.reduce((sum, [w]) => sum + w, 0), round = n => Math.round(n * 1e3) / 1e3;
  const sum = arm => round(total ? scored.reduce((n, [w, row]) => n + w * row[arm], 0) / total : 0);
  if (round(e.score) !== sum('with')) return `score ${e.score} is not what its grader rows add up to (${sum('with')})`;
  if (c.nearMiss) return null;
  if (round(e.without) !== sum('without')) return `without ${e.without} is not what its grader rows add up to (${sum('without')})`;
  return round(e.delta) === round(e.score - e.without) ? null : `delta ${e.delta} is not score minus without`;
}

/** Reasons the tree is not attested for one matrix entry (the primary unless `id` is given). */
export function verifyEvidence(root, cfg, id = entryId(primary(cfg))) {
  const snap = snapshot(root), reasons = [];
  for (const skill of skills(root)) {
    const recorded = readEvidence(root, skill)[id] ?? {}, names = cases(root, skill);
    if (!names.length) reasons.push(`no cases: ${skill}`);
    for (const c of names) {
      const e = recorded[c], at = `${skill}/${c}`;
      let loaded; try { loaded = loadCase(join(root, 'evals', skill, c)); } catch (err) { reasons.push(`case cannot be read: ${at} — ${err.message}`); continue; }
      if (!e) reasons.push(`no evidence: ${at}`);
      else if (e.key !== caseKey(snap, skill, c)) reasons.push(`stale evidence: ${at}`);
      else if (mismatch(e, loaded)) reasons.push(`evidence does not match its case: ${at} — ${mismatch(e, loaded)}`);
      else if (!verdict(e, cfg).ok) reasons.push(`case failed: ${at} — ${verdict(e, cfg).why}`);
    }
  }
  return reasons;
}

/** A change under skills/ since the base must come with a version bump and a changelog line.
 * Compares the working tree, so it reads the same before and after the commit. */
export function releaseReasons(root, base = 'origin/main') {
  const from = forkPoint(root, base);
  if (!from) return [];
  const changed = git(root, ['diff', '--name-only', from, '--', 'skills']) + git(root, ['ls-files', '-o', '--exclude-standard', '--', 'skills']);
  if (!changed.trim()) return [];
  const versionAt = text => { try { return JSON.parse(text).version; } catch { return null; } };
  const was = spawnSync('git', ['show', `${from}:package.json`], { cwd: root, encoding: 'utf8' });
  const reasons = [];
  if (was.status === 0 && versionAt(was.stdout) === versionAt(readFileSync(join(root, 'package.json'), 'utf8'))) reasons.push('version not bumped');
  if (!/^\+(?!\+\+)\s*[^#\s]/m.test(git(root, ['diff', from, '--', 'CHANGELOG.md']))) reasons.push('changelog not updated');
  return reasons;
}

export function verify(root, { base } = {}) {
  const reasons = [...verifyEvidence(root, strictest(root, loadConfig(root), base)), ...releaseReasons(root, base)];
  return { ok: reasons.length === 0, reasons };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args[0] !== 'verify') { console.error('usage: node scripts/attest.mjs verify [--base <ref>]'); process.exit(1); }
  const { ok, reasons } = verify(ROOT, { base: args.includes('--base') ? args[args.indexOf('--base') + 1] : undefined });
  for (const r of reasons) console.error(`attest: ${r}`);
  console.log(ok ? 'attest: verified' : `attest: NOT verified (${reasons.length} reason${reasons.length === 1 ? '' : 's'}) — see docs/gate-runbook.md`);
  process.exitCode = ok ? 0 : 1;
}
