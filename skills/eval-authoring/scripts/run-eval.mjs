#!/usr/bin/env node
// Measures what a skill changes. Runs a headless agent on one eval case with the skill installed
// and again without it, applies the case's graders to both runs, and prints the delta as JSON.
// `node run-eval.mjs --help` lists the flags. No dependencies. Everything agent-specific is the
// table in adapters.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ADAPTERS } from './adapters.mjs';

const JUDGE_VOTES = 3;
const JUDGE_MAX_CHARS = 60000;
const JUDGE_TIMEOUT_MS = 180000;
const JUDGE_SYSTEM = 'You are a strict grader. Judge only the content you are given against the rubric.';
export const INSIDE = 'RUN_EVAL_INSIDE'; // set for every agent this runner starts: a measured run must not start another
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
    const type = g.type;
    const grader = { name: n.slice(0, -3), type, weight: g.weight ?? 1, file: (g.target ?? g.focus)?.path ?? g.path ?? null, pattern: g.pattern, flags: g.flags ?? '', rubric: body };
    const bad = !Object.hasOwn(GRADERS, type) ? `unsupported grader type "${g.type}"`
      : typeof grader.weight !== 'number' ? `weight must be a number, got ${grader.weight}`
      : type === 'file_exists' && !grader.file ? 'a file_exists grader needs path'
      : type === 'regex' && g.pattern === undefined ? 'a regex grader needs pattern'
      : type === 'regex' && typeof g.pattern !== 'string' ? 'pattern must be a quoted string'
      : type === 'llm' && !body ? 'an llm grader needs a rubric under the frontmatter' : null;
    if (bad) throw new Error(`${join(gdir, n)}: ${bad}`);
    if (type === 'regex') try { new RegExp(g.pattern, grader.flags); } catch (err) { throw new Error(`${join(gdir, n)}: ${err.message}`); }
    return grader;
  });
  return {
    name: basename(dir), dir, prompt, fixture, graders, nearMiss: graders.some(g => g.type === 'not_fired'),
    runs: fields.runs ?? 1, maxTurns: fields.max_turns ?? null, timeoutMs: (fields.timeout_seconds ?? 900) * 1000, tools: fields.allowed_tools ?? null,
  };
}

/** True where a child process can be given a private view of the filesystem (Linux, as root). */
export const CAN_HIDE = process.platform === 'linux' && process.getuid?.() === 0 && spawnSync('unshare', ['-m', 'true']).status === 0;
const HIDE_SH = 'n=$1; shift; while [ "$n" -gt 0 ]; do mount -t tmpfs none "$1" || exit 97; shift; n=$((n-1)); done; exec "$@"';

// What an interrupted runner must not leave behind: agents still spending, and temp folders that
// hold a copy of every skill for the next run without one to find.
const live = new Set(), temps = new Set();
const temp = () => { const dir = mkdtempSync(join(tmpdir(), 'run-eval-')); temps.add(dir); return dir; };
function onInterrupt() {
  if (onInterrupt.armed) return;
  onInterrupt.armed = true;
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.on(signal, () => {
    for (const pid of live) try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
    process.exit(code);
  });
}

/** One headless agent call. Resolves (never rejects) with { text, costUsd, loaded, error, raw, ms }.
 * The child gets its own process group so a timeout, or anything the agent left running, dies with it.
 * `hide` lists folders the agent's process sees as empty; nothing changes for anyone else. */
export function invoke(adapter, prompt, call, { cwd, timeoutMs, log, hide = [] }) {
  return new Promise(done => {
    const started = Date.now();
    let out = '', err = '', timedOut = false, settled = false;
    const [bin, argv] = hide.length ? ['unshare', ['-m', 'sh', '-c', HIDE_SH, 'sh', String(hide.length), ...hide, adapter.bin, ...adapter.argv(call)]] : [adapter.bin, adapter.argv(call)];
    const child = spawn(bin, argv, { cwd, detached: true, env: { ...process.env, ...adapter.env, [INSIDE]: '1' } });
    live.add(child.pid);
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8'); // a character split across two reads is still one character
    const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; killGroup(); }, timeoutMs);
    const finish = (startError, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup();
      live.delete(child.pid);
      if (log) writeFileSync(log, out);
      const parsed = adapter.parse(out);
      // 126 and 127 are the shell's "cannot run it" and "not found", when the tool was started through one
      if (code === 126 || code === 127) startError = `cannot start ${adapter.bin}: ${err.trim().slice(-200) || 'not found'}`;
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
 * agent where the OS allows; a run whose transcript names a path below one (or the folder
 * itself, where nothing is hidden: hidden, it is empty) found the answer, and is an error. */
async function runArm(kind, n, c, ctx) {
  const home = temp();
  ctx.homes.push({ home, label: `${kind}-${n}` });
  const ws = join(home, 'workspace');
  cpSync(ctx.template, ws, { recursive: true });
  const call = { model: ctx.model, tools: c.tools ?? ctx.adapter.tools, maxTurns: c.maxTurns, maxCostUsd: ctx.maxCostUsd, skillsHome: kind === 'with' ? ctx.skillsHome : null, rule: RULE, system: null };
  const r = await invoke(ctx.adapter, c.prompt, call, { cwd: ws, timeoutMs: c.timeoutMs, log: join(ctx.root, `${kind}-${n}.log`), hide: ctx.canHide ? ctx.sources : [] });
  const seen = ctx.sources.find(p => r.raw.includes(ctx.canHide ? p + '/' : p));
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
export async function runCase(caseDir, { skill, collection, agent, model = null, judgeModel = null, runs, maxCostUsd = null, withOnly = false, keep = false, hide = [], canHide = CAN_HIDE, adapters = ADAPTERS } = {}) {
  if (process.env[INSIDE]) throw new Error('refusing to start inside a measured run: a measurement never starts another, nothing was spent');
  agent ??= Object.keys(adapters)[0];
  const adapter = adapters[agent];
  if (!adapter) throw new Error(`unknown agent "${agent}" — known: ${Object.keys(adapters).join(', ')}`);
  if (!skill) throw new Error('--skill <skillDir> is required');
  const c = loadCase(caseDir);
  const n = runs ?? c.runs;
  if (!Number.isInteger(n) || n < 1) throw new Error(`runs must be a whole number of 1 or more, got ${n}`);
  if (maxCostUsd !== null && !(maxCostUsd > 0)) throw new Error(`the cost cap must be a number above 0, got ${maxCostUsd}`);
  const started = Date.now();
  onInterrupt();
  const root = temp(); // fixture template, judge cwd, transcripts
  const skillsHome = temp();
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
    const { nearMiss } = c, single = nearMiss || withOnly;
    const withRuns = [], withoutRuns = [];
    for (let i = 1; i <= n; i++) {
      const [w, wo] = await Promise.all([runArm('with', i, c, ctx), single ? null : runArm('without', i, c, ctx)]);
      withRuns.push(w);
      if (wo) withoutRuns.push(wo);
    }
    const all = [...withRuns, ...withoutRuns];
    const score = mean(withRuns.map(r => r.score));
    const without = single ? null : mean(withoutRuns.map(r => r.score));
    const frac = (list, i) => (list.length && list[0].rows[i] ? mean(list.map(r => (r.rows[i].pass ? 1 : 0))) : null);
    return {
      case: c.name, skill: name, agent, model, judgeModel: ctx.judgeModel, runs: n, nearMiss,
      score, without, delta: single ? null : round(score - without),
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
    for (const dir of [root, skillsHome, ...homes.map(h => h.home)]) temps.delete(dir);
  }
}

const USAGE = `usage: node run-eval.mjs <caseDir> --skill <skillDir> [flags]
Runs the case with the skill and without it; prints { score, without, delta, fired, errors, costUsd, ... } as JSON.
  --skill <dir>        the skill folder to measure (any folder holding a SKILL.md)
  --collection <dir>   sibling skills to install beside it in the with-skill run
  --hide <dir>         a folder the agent must not see, such as the other cases; repeatable
  --agent <id>         the entry of adapters.mjs to drive (default: the first)
  --model <id>         the agent's model
  --judge-model <id>   the model that votes on rubrics (default: --model)
  --runs N             repeat the case N times, overriding its own setting
  --max-cost-usd N     the most one agent run may spend; a run that hits it is an error
  --with-only          skip the without-skill run: score only, "without" and "delta" are null
  --keep               keep transcripts and workspaces; the result names the folder
  --out <file.json>    also write the result to a file`;

/** Throws on an argument the usage does not name: a mistyped --max-cost-usd would be no cap. */
export function parseArgs(argv) {
  const o = { caseDir: argv[0], out: undefined, skill: undefined, collection: undefined, hide: [], agent: undefined, model: null, judgeModel: null, runs: undefined, maxCostUsd: null, withOnly: false, keep: false };
  const key = { '--out': 'out', '--skill': 'skill', '--collection': 'collection', '--hide': 'hide', '--agent': 'agent', '--model': 'model', '--judge-model': 'judgeModel', '--runs': 'runs', '--max-cost-usd': 'maxCostUsd' };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i], k = key[a];
    if (a === '--with-only') o.withOnly = true;
    else if (a === '--keep') o.keep = true;
    else if (!k) throw new Error(`unknown argument ${a}`);
    else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${a} needs a value`);
    else if (k === 'hide') o.hide.push(argv[++i]);
    else o[k] = k === 'runs' || k === 'maxCostUsd' ? Number(argv[++i]) : argv[++i];
  }
  return o;
}

async function main(argv) {
  if (argv.includes('--help')) return console.log(USAGE);
  if (!argv[0] || argv[0].startsWith('--') || !argv.includes('--skill')) { console.error(USAGE); process.exitCode = 1; return; }
  let parsed; try { parsed = parseArgs(argv); } catch (err) { console.error(`run-eval: ${err.message}\n${USAGE}`); process.exitCode = 1; return; }
  const { caseDir, out, ...options } = parsed;
  const result = await runCase(caseDir, options);
  const json = JSON.stringify(result, null, 1);
  if (out) writeFileSync(out, json + '\n');
  console.log(json);
  if (result.errors.length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).catch(err => { console.error(`run-eval: ${err.message}`); process.exitCode = 1; });
}
