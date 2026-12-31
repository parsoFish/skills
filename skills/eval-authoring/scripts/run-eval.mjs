#!/usr/bin/env node
// Measures what a skill changes. Runs a headless agent on one eval case with the skill installed
// and again without it, applies the case's graders to both runs, and prints the delta as JSON.
// Usage: node run-eval.mjs <caseDir> --skill <skillDir> [--collection <dir>] [--hide <dir>] [--agent <id>]
//          [--model <id>] [--judge-model <id>] [--runs N] [--max-cost-usd N] [--out <file.json>] [--keep]
// No dependencies. Everything agent-specific is the table in adapters.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { ADAPTERS } from './adapters.mjs';

const JUDGE_VOTES = 3;
const JUDGE_MAX_CHARS = 60000;
const JUDGE_TIMEOUT_MS = 180000;
const JUDGE_SYSTEM = 'You are a strict grader. Judge only the content you are given against the rubric.';
const round = n => Math.round(n * 1e4) / 1e4;
const mean = list => round(list.reduce((sum, n) => sum + n, 0) / list.length);

/** One frontmatter value: a quoted scalar, a number, a boolean, a flow list or a flow map. */
export function parseValue(raw) {
  const v = raw.trim();
  if (v.startsWith('"')) return JSON.parse(v);
  if (v.startsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  if (v.startsWith('[')) return v.slice(1, -1).split(',').map(parseValue).filter(x => x !== '');
  if (v.startsWith('{')) {
    return Object.fromEntries(v.slice(1, -1).split(',').filter(p => p.includes(':')).map(p => [p.slice(0, p.indexOf(':')).trim(), parseValue(p.slice(p.indexOf(':') + 1))]));
  }
  if (v === 'true' || v === 'false') return v === 'true';
  return v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;
}

export function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const fields = {};
  for (const line of m ? m[1].split(/\r?\n/) : []) {
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (kv) fields[kv[1]] = parseValue(kv[2]);
  }
  return { fields, body: (m ? text.slice(m[0].length) : text).trim() };
}

const readTarget = (arm, file) => (file ? (existsSync(join(arm.ws, file)) ? readFileSync(join(arm.ws, file), 'utf8') : null) : arm.text);

/** How each grader type judges one finished run. `fired` is an indicator (it scores nothing);
 * `not_fired` makes the case a near-miss: only the with-skill run happens and it must stay out. */
const GRADERS = {
  fired: (g, arm) => ({ pass: arm.loaded.includes(arm.skill), detail: `loaded: ${arm.loaded.join(', ') || 'no skill'}` }),
  not_fired: (g, arm) => ({ pass: !arm.loaded.includes(arm.skill), detail: `loaded: ${arm.loaded.join(', ') || 'no skill'}` }),
  file_exists: (g, arm) => {
    const pass = existsSync(join(arm.ws, g.file)) && !existsSync(join(arm.template, g.file));
    return { pass, detail: pass ? 'created' : existsSync(join(arm.ws, g.file)) ? 'existed before the run' : 'missing' };
  },
  regex: (g, arm) => {
    const text = readTarget(arm, g.file);
    if (text === null) return { pass: false, detail: `${g.file} missing` };
    const pass = new RegExp(g.pattern, g.flags).test(text);
    return { pass, detail: pass ? 'matched' : 'no match' };
  },
  llm: async (g, arm, ctx) => {
    const content = readTarget(arm, g.file);
    if (content === null) return { pass: false, detail: `${g.file} missing` };
    const prompt = `Rubric:\n${g.rubric}\n\n${g.file ? `Content of ${g.file}` : 'The final message of the run'}:\n<<<\n${content.slice(0, JUDGE_MAX_CHARS)}\n>>>\n\n`
      + 'PASS means the rubric scores 1, FAIL means it scores 0. Answer on the first line with exactly "VERDICT: PASS" or "VERDICT: FAIL", then one sentence of reason.';
    const call = { model: ctx.judgeModel, tools: [], maxTurns: 1, skillsHome: null, system: JUDGE_SYSTEM };
    const votes = await Promise.all(Array.from({ length: JUDGE_VOTES }, () => invoke(ctx.adapter, prompt, call, { cwd: ctx.judgeDir, timeoutMs: JUDGE_TIMEOUT_MS })));
    const words = votes.map(v => (v.error ? 'ERROR' : /VERDICT:\s*PASS/i.test(v.text) ? 'PASS' : 'FAIL'));
    const pass = words.filter(w => w === 'PASS').length > JUDGE_VOTES / 2;
    const dissent = votes.find((v, i) => words[i] !== (pass ? 'PASS' : 'FAIL'));
    const why = (pass ? dissent : votes[words.indexOf('FAIL')])?.text.replace(/VERDICT:\s*\w+/i, '').trim().replace(/\s+/g, ' ').slice(0, 160);
    return { pass, detail: `judge ${words.join(' ')}${why ? ` — ${why}` : ''}`, costUsd: votes.reduce((s, v) => s + v.costUsd, 0), error: words.includes('ERROR') ? `judge call failed: ${votes.find(v => v.error).error}` : null };
  },
};

/** Reads a case folder: prompt.md (settings + prompt), fixture.sh (optional), graders/*.md. */
export function loadCase(caseDir) {
  const dir = resolve(caseDir);
  const { fields, body: prompt } = parseFrontmatter(readFileSync(join(dir, 'prompt.md'), 'utf8'));
  const fixture = existsSync(join(dir, 'fixture.sh')) ? 'fixture.sh' : null;
  const gdir = join(dir, 'graders');
  const graders = (existsSync(gdir) ? readdirSync(gdir) : []).filter(n => n.endsWith('.md')).sort().map(n => {
    const { fields: g, body } = parseFrontmatter(readFileSync(join(gdir, n), 'utf8'));
    const type = g.type === 'tool_used' && g.tool === 'Skill' ? 'fired' : g.type; // the older spelling of `fired`
    if (!Object.hasOwn(GRADERS, type)) throw new Error(`${join(gdir, n)}: unsupported grader type "${g.type}"`);
    return { name: n.slice(0, -3), type, weight: g.weight ?? 1, file: (g.target ?? g.focus)?.path ?? g.path ?? null, pattern: g.pattern, flags: g.flags ?? '', rubric: body };
  });
  return {
    name: basename(dir), dir, prompt, fixture, graders,
    runs: fields.runs ?? 1, maxTurns: fields.max_turns ?? null, timeoutMs: (fields.timeout_seconds ?? 900) * 1000, tools: fields.allowed_tools ?? null,
  };
}

/** True where a child process can be given a private view of the filesystem (Linux, as root). */
export const CAN_HIDE = process.platform === 'linux' && process.getuid?.() === 0 && spawnSync('unshare', ['-m', 'true']).status === 0;
const HIDE_SH = 'n=$1; shift; while [ "$n" -gt 0 ]; do mount -t tmpfs none "$1" || exit 97; shift; n=$((n-1)); done; exec "$@"';

/** One headless agent call. Resolves (never rejects) with { text, costUsd, loaded, error, raw, ms }.
 * The child gets its own process group so a timeout, or anything the agent left running, dies with it.
 * `hide` lists folders the agent's process sees as empty; nothing changes for anyone else. */
export function invoke(adapter, prompt, call, { cwd, timeoutMs, log, hide = [] }) {
  return new Promise(done => {
    const started = Date.now();
    let out = '', err = '', timedOut = false, settled = false;
    const [bin, argv] = hide.length ? ['unshare', ['-m', 'sh', '-c', HIDE_SH, 'sh', String(hide.length), ...hide, adapter.bin, ...adapter.argv(call)]] : [adapter.bin, adapter.argv(call)];
    const child = spawn(bin, argv, { cwd, detached: true, env: { ...process.env, ...adapter.env } });
    const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; killGroup(); }, timeoutMs);
    const finish = (startError, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup();
      if (log) writeFileSync(log, out);
      const parsed = adapter.parse(out);
      const error = startError ?? (timedOut ? `timed out after ${timeoutMs / 1000}s` : parsed.error ?? (code ? `exit ${code}: ${err.trim().slice(-300)}` : null));
      done({ ...parsed, error, raw: out, ms: Date.now() - started });
    };
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', e => finish(`cannot start ${adapter.bin}: ${e.message}`));
    child.on('close', code => finish(null, code));
    // a process the agent detached can hold the pipes open after the agent itself exits
    child.on('exit', code => { killGroup(); setTimeout(() => finish(null, code), 500); });
    child.stdin.end(prompt);
  });
}

function skillName(dir) {
  const md = join(dir, 'SKILL.md');
  if (!existsSync(md)) throw new Error(`${dir}: no SKILL.md — --skill must point at a skill folder`);
  return parseFrontmatter(readFileSync(md, 'utf8')).fields.name ?? basename(dir);
}

const RULE = 'Work only inside the current directory and the folders of installed skills. Do not search or read any other location on this machine.';

/** Runs one arm once: a fresh copy of the fixture, the agent, then every grader that applies.
 * Each workspace sits alone in its own temp directory, so nothing about the other arm or the
 * skill is in its ancestry. The case, the skill source and any --hide path are hidden from the
 * agent where the OS allows; a run whose transcript still names one found the answer on the
 * machine, and is an error. */
async function runArm(kind, n, c, ctx) {
  const home = mkdtempSync(join(tmpdir(), 'run-eval-'));
  ctx.homes.push({ home, label: `${kind}-${n}` });
  const ws = join(home, 'workspace');
  cpSync(ctx.template, ws, { recursive: true });
  const call = { model: ctx.model, tools: c.tools ?? ctx.adapter.tools, maxTurns: c.maxTurns, maxCostUsd: ctx.maxCostUsd, skillsHome: kind === 'with' ? ctx.skillsHome : null, rule: RULE, system: null };
  const r = await invoke(ctx.adapter, c.prompt, call, { cwd: ws, timeoutMs: c.timeoutMs, log: join(ctx.root, `${kind}-${n}.log`), hide: ctx.canHide ? ctx.sources : [] });
  const seen = ctx.sources.find(p => r.raw.includes(p));
  const leak = seen ? `left its workspace and saw ${seen} — the answer was on the machine, nothing was measured` : null;
  const arm = { ws, template: ctx.template, text: r.text ?? '', loaded: r.loaded ?? [], skill: ctx.skill };
  const rows = await Promise.all(c.graders.map(g => (kind === 'without' && g.type === 'fired' ? null : GRADERS[g.type](g, arm, ctx))));
  const scored = c.graders.map((g, i) => ({ g, row: rows[i] })).filter(x => x.row && x.g.type !== 'fired');
  const weight = scored.reduce((s, x) => s + x.g.weight, 0);
  return {
    rows, loaded: arm.loaded,
    score: weight ? scored.reduce((s, x) => s + (x.row.pass ? x.g.weight : 0), 0) / weight : 0,
    costUsd: (r.costUsd ?? 0) + rows.reduce((s, row) => s + (row?.costUsd ?? 0), 0),
    errors: [r.error, leak, ...rows.map(row => row?.error)].filter(Boolean).map(e => `${kind}#${n}: ${e}`),
  };
}

/** Runs a case and returns the result object the CLI prints. Throws only on a setup problem
 * (bad arguments, a failing fixture); a failing agent run is reported in `errors`. */
export async function runCase(caseDir, { skill, collection, agent, model = null, judgeModel = null, runs, maxCostUsd = null, keep = false, hide = [], canHide = CAN_HIDE, adapters = ADAPTERS } = {}) {
  agent ??= Object.keys(adapters)[0];
  const adapter = adapters[agent];
  if (!adapter) throw new Error(`unknown agent "${agent}" — known: ${Object.keys(adapters).join(', ')}`);
  if (!skill) throw new Error('--skill <skillDir> is required');
  const c = loadCase(caseDir);
  const n = runs ?? c.runs;
  if (!Number.isInteger(n) || n < 1) throw new Error(`runs must be a whole number of 1 or more, got ${n}`);
  if (maxCostUsd !== null && !(maxCostUsd > 0)) throw new Error(`the cost cap must be a number above 0, got ${maxCostUsd}`);
  const started = Date.now();
  const root = mkdtempSync(join(tmpdir(), 'run-eval-')); // fixture template, judge cwd, transcripts
  const skillsHome = mkdtempSync(join(tmpdir(), 'run-eval-'));
  const homes = [];
  try {
    const template = join(root, 'template');
    const judgeDir = join(root, 'judge');
    for (const d of [template, judgeDir]) mkdirSync(d);
    if (c.fixture) {
      const f = spawnSync('bash', [join(c.dir, c.fixture)], { cwd: template, encoding: 'utf8' });
      if (f.status !== 0) throw new Error(`${c.fixture} failed (exit ${f.status}): ${(f.stderr || f.stdout || '').trim().slice(-400)}`);
    }
    const name = skillName(resolve(skill));
    const sources = collection ? readdirSync(resolve(collection)).map(d => join(resolve(collection), d)).filter(d => existsSync(join(d, 'SKILL.md'))) : [];
    for (const dir of [...sources, resolve(skill)]) {
      const dest = join(skillsHome, adapter.skills, skillName(dir));
      rmSync(dest, { recursive: true, force: true });
      cpSync(dir, dest, { recursive: true });
    }
    const ctx = { root, homes, canHide, sources: [c.dir, resolve(skill), ...(collection ? [resolve(collection)] : []), ...hide.map(p => resolve(p))].filter(existsSync), template, judgeDir, skillsHome, adapter, model, judgeModel: judgeModel ?? model, maxCostUsd, skill: name };
    const nearMiss = c.graders.some(g => g.type === 'not_fired');
    const withRuns = [], withoutRuns = [];
    for (let i = 1; i <= n; i++) {
      const [w, wo] = await Promise.all([runArm('with', i, c, ctx), nearMiss ? null : runArm('without', i, c, ctx)]);
      withRuns.push(w);
      if (wo) withoutRuns.push(wo);
    }
    const all = [...withRuns, ...withoutRuns];
    const score = mean(withRuns.map(r => r.score));
    const without = nearMiss ? null : mean(withoutRuns.map(r => r.score));
    const frac = (list, i) => (list.length && list[0].rows[i] ? mean(list.map(r => (r.rows[i].pass ? 1 : 0))) : null);
    return {
      case: c.name, skill: name, agent, model, judgeModel: ctx.judgeModel, runs: n, nearMiss,
      score, without, delta: nearMiss ? null : round(score - without),
      fired: withRuns.every(r => r.loaded.includes(name)),
      others: [...new Set(withRuns.flatMap(r => r.loaded))].filter(s => s !== name).sort(),
      errors: all.flatMap(r => r.errors),
      costUsd: round(all.reduce((s, r) => s + r.costUsd, 0)), durationMs: Date.now() - started,
      graders: c.graders.map((g, i) => ({
        name: g.name, type: g.type, with: frac(withRuns, i), without: frac(withoutRuns, i),
        detail: withRuns[0].rows[i].detail + (withoutRuns[0]?.rows[i] ? ` | without: ${withoutRuns[0].rows[i].detail}` : ''),
      })),
      ...(keep ? { kept: root } : {}),
    };
  } finally {
    for (const { home, label } of homes) if (keep) renameSync(join(home, 'workspace'), join(root, label));
    for (const dir of [skillsHome, ...homes.map(h => h.home), ...(keep ? [] : [root])]) rmSync(dir, { recursive: true, force: true });
  }
}

async function main(argv) {
  const flag = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const num = name => (flag(name) === undefined ? undefined : Number(flag(name)));
  const usage = 'usage: node run-eval.mjs <caseDir> --skill <skillDir> [--collection <dir>] [--hide <dir>] [--agent <id>]\n'
    + '         [--model <id>] [--judge-model <id>] [--runs N] [--max-cost-usd N] [--out <file.json>] [--keep]\n'
    + 'Runs the case with the skill and without it; prints { score, without, delta, fired, errors, ... } as JSON.';
  if (argv.includes('--help')) return console.log(usage);
  const caseDir = argv[0];
  if (!caseDir || caseDir.startsWith('--') || !flag('--skill')) { console.error(usage); process.exitCode = 1; return; }
  const result = await runCase(caseDir, {
    skill: flag('--skill'), collection: flag('--collection'), agent: flag('--agent'), model: flag('--model') ?? null,
    judgeModel: flag('--judge-model') ?? null, runs: num('--runs'), maxCostUsd: num('--max-cost-usd') ?? null, keep: argv.includes('--keep'), hide: flag('--hide') ? [flag('--hide')] : [],
  });
  const json = JSON.stringify(result, null, 1);
  if (flag('--out')) writeFileSync(flag('--out'), json + '\n');
  console.log(json);
  if (result.errors.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch(err => { console.error(`run-eval: ${err.message}`); process.exitCode = 1; });
}
