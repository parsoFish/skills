#!/usr/bin/env node
// Ablate: does every file earn its bytes? The measured half of the weight tenet (scripts/weight.mjs
// is the static half). For one skill: build variants in a temp dir with ONE reference file or ONE
// SKILL.md section removed, run the skill's eval cases against each variant through the evidence
// runner, and report every removal that does not lower any case's score. That content is dead
// weight: delete it. A variant is compared with the full skill, so only the with-skill arm runs.
//
//   node scripts/ablate.mjs <skill> --dry-run                 the plan; spends nothing
//   node scripts/ablate.mjs <skill> --max-cost-usd 10 [--agent <id>] [--model <id>] [--runs N] [--json]
//
// Spends real money: on demand only, never in CI. One run of a case is noisy, so confirm a DEAD
// WEIGHT verdict with --runs 3 before deleting. --runner <path> swaps the runner (tests use a stub).
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdtempSync, cpSync, rmSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, relative, resolve, basename } from 'node:path';

const RUNNER = 'skills/eval-authoring/scripts/run-eval.mjs';
const walk = dir => (existsSync(dir) ? readdirSync(dir).sort().flatMap(f => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)])) : []);

/** A SKILL.md cut at every `## ` and `### ` heading, each piece with its full text; a heading inside a code fence is not a cut. */
function sections(text) {
  const out = []; let fenced = false, current = null;
  for (const line of text.split(/(?<=\n)/)) {
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && /^###? /.test(line)) out.push(current = { title: line.replace(/^#+ /, '').trim(), text: '' });
    if (current) current.text += line;
  }
  return out;
}

/** Every single removal worth measuring, heaviest first: {id, bytes, apply(variantDir)}. */
export function variants(skillDir) {
  const text = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
  const files = walk(join(skillDir, 'references')).map(p => relative(skillDir, p)).map(rel => ({ id: `file:${rel}`, bytes: statSync(join(skillDir, rel)).size, apply: dir => rmSync(join(dir, rel)) }));
  const parts = sections(text).map(s => ({ id: `section:${s.title}`, bytes: Buffer.byteLength(s.text), apply: dir => writeFileSync(join(dir, 'SKILL.md'), text.replace(s.text, '')) }));
  return [...files, ...parts].sort((a, b) => b.bytes - a.bytes || a.id.localeCompare(b.id));
}

export const casesOf = (root, skill) => walk(join(root, 'evals', skill)).filter(p => basename(p) === 'prompt.md').map(p => join(p, '..'));

/** Score the full skill, then each variant, on every case. `run({caseDir, skillDir, out})` returns
 * the runner's JSON ({score, costUsd, errors?}). Nothing starts once one more run like the dearest so
 * far could cross maxCostUsd, so the overshoot is at most one run. A run that errored proves nothing. */
export function ablate({ root, skill, maxCostUsd, run }) {
  const skillDir = join(root, 'skills', skill), cases = casesOf(root, skill), tmp = mkdtempSync(join(tmpdir(), 'ablate-'));
  let spent = 0, dearest = 0;
  const score = dir => {
    const scores = [];
    for (const caseDir of cases) {
      if (spent + dearest > maxCostUsd) return 'spend cap';
      const result = run({ caseDir, skillDir: dir, out: join(tmp, 'result.json') });
      spent += result.costUsd ?? 0; dearest = Math.max(dearest, result.costUsd ?? 0);
      if (result.errors?.length || typeof result.score !== 'number') return 'runner error';
      scores.push(result.score);
    }
    return scores;
  };
  try {
    const full = score(skillDir);
    const results = variants(skillDir).map(({ id, bytes, apply }, i) => {
      let scores = full;
      if (Array.isArray(full)) {
        const dir = join(tmp, String(i), skill);
        cpSync(skillDir, dir, { recursive: true }); apply(dir);
        scores = score(dir);
      }
      if (!Array.isArray(scores)) return { id, bytes, scores: null, verdict: `not measured (${scores})` };
      return { id, bytes, scores, verdict: scores.every((s, c) => s >= full[c]) ? 'DEAD WEIGHT' : 'earns its bytes' };
    });
    const deadBytes = results.filter(r => r.verdict === 'DEAD WEIGHT').reduce((n, r) => n + r.bytes, 0);
    return { skill, cases: cases.map(c => basename(c)), full: Array.isArray(full) ? full : null, results, deadBytes, costUsd: Math.round(spent * 1e4) / 1e4 };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

function main(argv, root) {
  const flag = name => argv.includes(name), value = name => (flag(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const skill = argv[0], skillDir = join(root, 'skills', skill ?? '');
  if (!skill || !existsSync(join(skillDir, 'SKILL.md'))) throw new Error('usage: ablate.mjs <skill> (--dry-run | --max-cost-usd <n>) [--agent <id>] [--model <id>] [--runs N] [--json]');
  const plan = variants(skillDir), cases = casesOf(root, skill);
  if (flag('--dry-run')) {
    console.log(`ablate ${skill}: (1 full skill + ${plan.length} variants) x ${cases.length} case(s) = ${(1 + plan.length) * cases.length} runner invocations, with-skill arm only`);
    for (const v of plan) console.log(`${String(v.bytes).padStart(7)} B  ${v.id}`);
    console.log(`cases: ${cases.map(c => basename(c)).join(', ') || 'NONE'}\nnothing spent (--dry-run)`);
    return 0;
  }
  const maxCostUsd = Number(value('--max-cost-usd'));
  if (!(maxCostUsd > 0)) throw new Error('refusing to spend without --max-cost-usd <n>; --dry-run prints the plan');
  const runner = resolve(root, value('--runner') ?? RUNNER);
  if (!existsSync(runner)) throw new Error(`runner not found: ${runner}`);
  const forwarded = ['--agent', '--model', '--runs'].flatMap(f => (flag(f) ? [f, value(f)] : []));
  const run = ({ caseDir, skillDir: dir, out }) => {
    rmSync(out, { force: true }); // the runner exits non-zero when a run errored but still writes --out
    spawnSync(process.execPath, [runner, caseDir, '--skill', dir, '--out', out, '--with-only', '--hide', join(root, 'evals'), '--hide', join(root, 'tests'), ...forwarded], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    if (!existsSync(out)) throw new Error(`the runner wrote no result for ${basename(caseDir)}`);
    return JSON.parse(readFileSync(out, 'utf8'));
  };
  const report = ablate({ root, skill, maxCostUsd, run });
  if (flag('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    const show = scores => (scores ? scores.map(s => s.toFixed(2)).join(' ') : '-');
    console.log(`ablate ${skill}: full skill scores ${show(report.full)}  (${report.cases.join(', ')})`);
    for (const r of report.results) console.log(`${String(r.bytes).padStart(7)} B  ${r.verdict.padEnd(24)}  ${show(r.scores).padEnd(5 * report.cases.length)}  ${r.id}`);
    console.log(`dead weight: ${report.deadBytes} B; spent $${report.costUsd} of $${maxCostUsd}`);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try { process.exitCode = main(process.argv.slice(2), process.cwd()); } catch (e) { console.error(`ablate: ${e.message}`); process.exitCode = 1; }
}
