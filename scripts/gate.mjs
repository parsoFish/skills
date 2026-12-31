#!/usr/bin/env node
// The gate. One command takes a tree from "skill and cases written" to "attested, ready to commit":
//   1 deterministic   lint, tests, weight — seconds, spends nothing
//   2 measured        every eval case whose evidence is missing, stale or failing is run with and
//                     without its skill by the published runner (skills/eval-authoring/scripts);
//                     evidence for untouched content is reused, so only what changed is paid for
//   3 report + verify evals/REPORT.md and the README catalog are regenerated, then the evidence is
//                     verified exactly as CI's `attested` job will verify it
// Evidence is written after every case, so a killed run loses nothing: run the gate again.
// Usage: node scripts/gate.mjs [--skill <name>] [--case <name>] [--force] [--model <id>] [--agent <id>]
//          [--max-cost-usd N] [--base <ref>]
// --model/--agent measure another matrix entry and record it without touching the primary's evidence.
// --max-cost-usd caps the whole run: a case starts only if its agent runs, each at the per-run cap of
// gate.config.json, could not take the total past N (rubric votes, cents each, come on top). What was
// left out is named and the gate fails; run it again to continue.
// The agent never sees evals/ or tests/, nor any folder gate.config.json lists under `hide` (other
// skill collections on this machine are look-alike answers for a run without the skill).
// The pass rule is the base commit's where that is stricter (attest.mjs `strictest`), as in CI.
// One verdict line, always: `gate: PASS …` 0 · `gate: RECORDED …` 0 · `gate: FAIL …` 1.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, realpathSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, strictest, primary, entryId, skills, cases, snapshot, caseKey, readEvidence, writeEvidence, verdict, mismatch, verifyEvidence, releaseReasons } from './attest.mjs';
import { writeReport } from './report.mjs';
import { runCase, loadCase, INSIDE } from '../skills/eval-authoring/scripts/run-eval.mjs';
import { ADAPTERS } from '../skills/eval-authoring/scripts/adapters.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const LEDGER_HEADER = '| date | commit | skills | cases | cost | duration | models | verdict |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';
const minutes = ms => `${(ms / 60000).toFixed(1)} min`;
const signed = n => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n}`);

const USAGE = 'node scripts/gate.mjs [--skill <name>] [--case <name>] [--force] [--model <id>] [--agent <id>] [--max-cost-usd N] [--base <ref>]';

/** Throws on anything the usage line does not name: a mistyped --max-cost-usd would be no cap. */
export function parseArgs(argv) {
  const out = { skill: undefined, case: undefined, model: undefined, agent: undefined, base: undefined, maxCostUsd: undefined, force: false };
  const key = { '--skill': 'skill', '--case': 'case', '--model': 'model', '--agent': 'agent', '--base': 'base', '--max-cost-usd': 'maxCostUsd' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--force') out.force = true;
    else if (!key[argv[i]]) throw new Error(`unknown argument ${argv[i]} — ${USAGE}`);
    else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${argv[i]} needs a value — ${USAGE}`);
    else out[key[argv[i]]] = argv[i] === '--max-cost-usd' ? Number(argv[++i]) : argv[++i];
  }
  return out;
}

/** The deterministic half. `sh(cmd, argv)` returns { status, out }. */
export function deterministic(root, sh) {
  const run = (name, cmd, argv) => { const r = sh(cmd, argv); return { name, ok: r.status === 0, detail: r.status === 0 ? '' : r.out.trim().split('\n').slice(-12).join('\n') }; };
  return [run('lint', 'node', ['scripts/lint-skills.mjs']), run('tests', 'npm', ['test', '--silent']), run('weight', 'node', ['scripts/weight.mjs'])];
}

/** Every case in scope, each marked `reuse` (current, passing evidence exists for this agent and
 * model) or `measure`. Content decides, not git history: an untouched skill is never re-bought. */
export function plan(root, cfg, id, { skill, case: only, force } = {}) {
  const snap = snapshot(root), out = [];
  for (const s of skills(root)) {
    if (skill && s !== skill) continue;
    const recorded = readEvidence(root, s)[id] ?? {};
    for (const c of cases(root, s)) {
      if (only && c !== only) continue;
      const key = caseKey(snap, s, c), prior = recorded[c];
      let current = !force && prior?.key === key && verdict(prior, cfg).ok;
      try { current &&= !mismatch(prior, loadCase(join(root, 'evals', s, c))); } catch { /* an unreadable case is measured, and fails there */ }
      out.push({ skill: s, case: c, key, prior, action: current ? 'reuse' : 'measure' });
    }
  }
  return out;
}

/** The runner's result, cut down to what verification and the report need. */
export function toEvidence(r, key, cli, at) {
  return {
    key, at, cli, judgeModel: r.judgeModel, runs: r.runs, nearMiss: r.nearMiss, score: r.score, without: r.without, delta: r.delta,
    fired: r.fired, others: r.others, errors: r.errors.map(e => e.slice(0, 300)), costUsd: r.costUsd, durationMs: r.durationMs,
    graders: r.graders.map(g => ({ ...g, detail: g.detail.slice(0, 240) })),
  };
}

export function caseLine(item, e, cfg, reused = false) {
  const v = verdict(e, cfg);
  const numbers = e.nearMiss ? `stayed out ${e.score === 1 ? 'yes' : 'NO'}` : `score ${e.score}  without ${e.without}  Δ ${signed(e.delta)}`;
  return `${reused ? 'reuse' : v.ok ? 'ok   ' : 'FAIL '} ${item.skill}/${item.case}  ${numbers}  $${e.costUsd.toFixed(2)}  ${minutes(e.durationMs)}${reused ? `  (measured ${e.at})` : ''}${v.ok ? '' : `  — ${v.why}`}`;
}

/** The most a case's agent runs can cost: every run of every arm at the per-run cap. A case that
 * cannot be read never starts an agent. */
function worstCost(root, item, cfg) {
  try { const c = loadCase(join(root, 'evals', item.skill, item.case)); return c.runs * (c.nearMiss ? 1 : 2) * cfg.maxCostUsd || 0; } catch { return 0; }
}

/** Runs the cases marked `measure`, `jobs` at a time, writing evidence as each one finishes.
 * Under `maxTotalUsd` a case starts only if its worst cost still fits; the rest are left out. */
export async function measure(root, cfg, entry, items, { run = runCase, cli = null, log = console.log, now = new Date(), maxTotalUsd = Infinity } = {}) {
  const id = entryId(entry), queue = items.filter(i => i.action === 'measure'), done = [];
  let spent = 0, held = 0; // held: the worst cost of the cases running now
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const most = worstCost(root, item, cfg);
      if (spent + held + most > maxTotalUsd) {
        if (!held) continue; // it can never fit: left out
        queue.unshift(item); // it may fit once a running case reports its real cost: that worker decides
        return;
      }
      held += most;
      let result;
      try {
        result = await run(join(root, 'evals', item.skill, item.case), {
          skill: join(root, 'skills', item.skill), collection: join(root, 'skills'), agent: entry.agent, model: entry.model,
          judgeModel: entry.judgeModel ?? cfg.judgeModel, maxCostUsd: cfg.maxCostUsd, hide: [join(root, 'evals'), join(root, 'tests'), ...(cfg.hide ?? [])],
        });
      } catch (err) { // a setup failure (a broken fixture, an unknown agent) is evidence of a failing case too
        result = { judgeModel: null, runs: 0, nearMiss: false, score: 0, without: 0, delta: 0, fired: false, others: [], errors: [`setup: ${err.message}`], costUsd: 0, durationMs: 0, graders: [] };
      }
      const e = toEvidence(result, item.key, cli, now.toISOString().slice(0, 10));
      const data = readEvidence(root, item.skill);
      writeEvidence(root, item.skill, { ...data, [id]: { ...data[id], [item.case]: e } });
      log(caseLine(item, e, cfg));
      done.push({ ...item, evidence: e });
      held -= most; spent += e.costUsd;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, cfg.jobs) }, worker));
  return done;
}

/** Drops recorded results whose case folder is gone, for every agent and model. */
export function prune(root) {
  for (const s of skills(root)) {
    const data = readEvidence(root, s), keep = new Set(cases(root, s));
    const pruned = Object.fromEntries(Object.entries(data).map(([id, byCase]) => [id, Object.fromEntries(Object.entries(byCase).filter(([c]) => keep.has(c)))]));
    if (JSON.stringify(pruned) !== JSON.stringify(data)) writeEvidence(root, s, pruned);
  }
}

export function ledgerLine({ date, commit, skills: names, cases: count, costUsd, durationMs, models, verdict: v }) {
  return `| ${date} | ${commit} | ${names} | ${count} | $${costUsd.toFixed(2)} | ${minutes(durationMs)} | ${models} | ${v} |`;
}
export function appendLedger(root, row) {
  const path = join(root, 'evals', 'ledger.md');
  if (!existsSync(path)) writeFileSync(path, LEDGER_HEADER);
  appendFileSync(path, ledgerLine(row) + '\n');
}

/** The whole gate. Everything it touches is injectable, so tests drive it against a scratch repo. */
export async function main(argv, { root = ROOT, run = runCase, env = process.env, log = console.log, sh } = {}) {
  sh ??= (cmd, args) => { const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }); return { status: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? '') }; };
  const end = (line, code = 0) => { log(`gate: ${line}`); return code; };
  if (env[INSIDE]) return end('FAIL refusing to start inside a measured run', 1);
  let args; try { args = parseArgs(argv); } catch (err) { return end(`FAIL ${err.message}`, 1); }
  const cfg = strictest(root, loadConfig(root), args.base);
  const entry = { ...primary(cfg), ...(args.agent ? { agent: args.agent } : {}), ...(args.model ? { model: args.model } : {}) };
  const id = entryId(entry), isPrimary = id === entryId(primary(cfg));
  if (args.maxCostUsd !== undefined && !(args.maxCostUsd > 0)) return end('FAIL --max-cost-usd must be a number above 0', 1);
  const row = { date: new Date().toISOString().slice(0, 10), commit: sh('git', ['rev-parse', '--short', 'HEAD']).out.trim(), models: `${id} judge ${entry.judgeModel ?? cfg.judgeModel}` };

  const steps = deterministic(root, sh);
  for (const s of steps) log(`${s.ok ? 'ok   ' : 'FAIL '} ${s.name}${s.detail ? `\n${s.detail}` : ''}`);
  const broken = steps.find(s => !s.ok);
  if (broken) return end(`FAIL ${broken.name}`, 1);
  const ignored = sh('git', ['ls-files', '-oi', '--exclude-standard', '--', 'skills']).out.trim();
  if (ignored) return end(`FAIL ignored by git, so measured but never shipped: ${ignored.split('\n').join(', ')}`, 1);

  const items = plan(root, cfg, id, args);
  const todo = items.filter(i => i.action === 'measure');
  log(`gate: ${id} — ${todo.length} case(s) to measure, ${items.length - todo.length} reused${todo.length ? ` (up to $${cfg.maxCostUsd} per agent run, ${cfg.jobs} at a time${args.maxCostUsd ? `, $${args.maxCostUsd} in total` : ''})` : ''}`);
  for (const i of items.filter(x => x.action === 'reuse')) log(caseLine(i, i.prior, cfg, true));
  const bin = ADAPTERS[entry.agent]?.bin;
  const cli = todo.length && bin ? sh(bin, ['--version']).out.match(/\d+\.\d+\.\d+/)?.[0] ?? null : null;
  const started = Date.now();
  const done = await measure(root, cfg, entry, items, { run, cli, log, maxTotalUsd: args.maxCostUsd });
  const left = todo.filter(i => !done.some(d => d.skill === i.skill && d.case === i.case));
  prune(root);
  writeReport(root);
  const costUsd = done.reduce((sum, d) => sum + d.evidence.costUsd, 0);
  const passed = items.filter(i => !left.includes(i) && verdict(done.find(d => d.skill === i.skill && d.case === i.case)?.evidence ?? i.prior, cfg).ok).length;
  const summary = `${done.length} measured, ${items.length - todo.length} reused, $${costUsd.toFixed(2)}, ${minutes(Date.now() - started)}`;
  const record = v => { if (done.length) appendLedger(root, { ...row, skills: [...new Set(done.map(d => d.skill))].join('+'), cases: `${done.length} cases`, costUsd, durationMs: Date.now() - started, verdict: v }); };

  if (left.length) {
    record(`SPEND CAP $${args.maxCostUsd}: ${left.length} not measured`);
    return end(`FAIL spend cap $${args.maxCostUsd} — not measured: ${left.map(i => `${i.skill}/${i.case}`).join(', ')} (${summary}); run again to continue`, 1);
  }
  if (!isPrimary) {
    record(`RECORDED ${passed}/${items.length} pass`);
    return end(`RECORDED ${id} — ${passed}/${items.length} case(s) pass (${summary}); the merge gate is ${entryId(primary(cfg))}`);
  }
  const reasons = verifyEvidence(root, cfg);
  for (const r of reasons) log(`FAIL  ${r}`);
  record(reasons.length ? `NOT ATTESTED: ${reasons.length} reason(s), ${passed}/${items.length} pass` : 'PASS');
  if (reasons.length) return end(`FAIL — ${reasons.length} reason(s), see docs/gate-runbook.md (${summary})`, 1);
  for (const r of releaseReasons(root, args.base)) log(`note: before the pull request — ${r} (npm run release:bump -- patch "<changelog line>")`);
  return end(`PASS (attested on ${id}: ${summary}) — commit evals/ and README.md with the change`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, err => { console.log(`gate: FAIL ${err.message}`); process.exitCode = 1; });
}
