#!/usr/bin/env node
// Weight: what does each skill cost an agent, and is this repository only ever getting smaller?
//
//   node scripts/weight.mjs                 the table; exit 1 on any breach
//   node scripts/weight.mjs --json          {ok, skills, repo, rows, dead, problems}
//   node scripts/weight.mjs --update        lower recorded values to today's; never raises, never adds
//   node scripts/weight.mjs --raise <metric-prefix> --who <name> --why <reason>
//                                           record growth; the entry stays in weight.json forever
//   --base <ref>                            the commit whose weight.json is the ratchet's memory
//
// Bytes, never lines; ~tokens = bytes / 4. Per skill, by how often the bytes are paid for:
//   always   name + description      in every session's context, whether or not the skill fires
//   trigger  SKILL.md body           once the skill fires
//   demand   references/**           only when the agent opens a reference
//   disk     everything else         scripts, assets: never in context unless read
// Two rules. BUDGET: a hard cap in weight.json, taken from measured public skill collections.
// RATCHET: a hand-written metric may not exceed the value recorded in weight.json; raising a recorded
// value or a budget takes a raises[] entry (who, why, when) that is checked against the base commit.
// A third, static: a file in a skill that nothing reachable from its SKILL.md names is dead weight.
import { readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, basename } from 'node:path';

// First match wins. `auto` is whatever tools and bots rewrite (evidence, the changelog, this ledger,
// version manifests, workflow pins): capped by the repo budget but never ratcheted, so an unattended
// bump or a release that adds a version digit cannot wedge a PR.
const CLASSES = [
  ['skills', /^skills\/[^/]+\//],
  ['auto', /^(evals\/(attest\/|[^/]+$)|CHANGELOG\.md$|weight\.json$|package\.json$|\.github\/(workflows\/|dependabot\.yml$))/],
  ['cases', /^evals\//],
  ['harness', /./],
];
const SCRIPT = /^(scripts|skills\/[^/]+\/scripts)\//;
const UNRATCHETED = /^repo\/(auto|bytes|files|perSkill)$/;
const bytes = s => Buffer.byteLength(s);

/** name, description (quotes and YAML folding removed: the text an agent is shown) and body. */
export function frontmatter(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const field = key => {
    const m = block?.[1].match(new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm'));
    return (m?.[1] ?? '').replace(/^[>|][+-]?[ \t]*\r?\n/, '').replace(/\s*\r?\n\s*/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2');
  };
  return { name: field('name'), description: field('description'), body: block ? text.slice(block[0].length) : text };
}

/** Every file that is or would be committed: tracked, plus untracked and not ignored. Sorted. */
export function listFiles(root) {
  const out = execFileSync('git', ['ls-files', '-coz', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  return [...new Set(out.split('\0'))].filter(p => p && existsSync(join(root, p))).sort();
}

/** Pure over (root, paths): per-skill and repo byte counts, and the same numbers as flat metrics. */
export function measure(root, paths) {
  const skills = {}, repo = { harness: 0, cases: 0, auto: 0, bytes: 0, files: 0, perSkill: 0, maxScript: 0 };
  let largest = '';
  for (const p of [...paths].sort()) {
    const size = statSync(join(root, p)).size, cls = CLASSES.find(([, re]) => re.test(p))[0];
    repo.bytes += size; repo.files++;
    if (SCRIPT.test(p) && size > repo.maxScript) { repo.maxScript = size; largest = p; }
    if (cls !== 'skills') { repo[cls] += size; continue; }
    const [, name, ...rest] = p.split('/'), rel = rest.join('/');
    const s = skills[name] ??= { always: 0, trigger: 0, demand: 0, disk: 0, files: 0 };
    s.files++;
    if (rel === 'SKILL.md') {
      const fm = frontmatter(readFileSync(join(root, p), 'utf8'));
      s.always = bytes(fm.name) + bytes(fm.description); s.trigger = bytes(fm.body);
    } else if (rel.startsWith('references/')) s.demand += size;
    else s.disk += size;
  }
  repo.perSkill = Math.round(repo.bytes / Math.max(1, Object.keys(skills).length));
  const metrics = {};
  for (const [name, s] of Object.entries(skills)) for (const [k, v] of Object.entries(s)) metrics[`skill/${name}/${k}`] = v;
  for (const [k, v] of Object.entries(repo)) metrics[`repo/${k}`] = v;
  return { skills, repo, metrics: sorted(metrics), largest };
}

const sorted = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
/** The cap for a metric: an exact key wins; a bare key (`always`) is the cap for every skill. */
const budgetFor = (budgets = {}, metric) => budgets[metric] ?? (metric.startsWith('skill/') ? budgets[metric.split('/').pop()] : null) ?? null;

/** One row per metric: value against its budget and its recorded value. Pure. */
export function judge(metrics, { budgets = {}, baseline = {} } = {}) {
  return Object.keys(metrics).sort().map(metric => {
    const value = metrics[metric], budget = budgetFor(budgets, metric);
    const ratcheted = !UNRATCHETED.test(metric), base = ratcheted ? baseline[metric] ?? null : null;
    const bad = [];
    if (budget !== null && value > budget) bad.push(`OVER BUDGET +${value - budget}`);
    if (ratcheted && base === null) bad.push('UNRECORDED (--raise)');
    else if (ratcheted && value > base) bad.push(`GREW +${value - base} (--raise)`);
    const verdict = bad.join(', ') || (ratcheted && value < base ? `ok, ${value - base} (--update)` : 'ok');
    return { metric, value, budget, baseline: base, verdict, ok: bad.length === 0 };
  });
}

/** Lower every recorded value that today's measurement beats; drop metrics that no longer exist. */
export function update(config, metrics) {
  const baseline = {};
  for (const [k, v] of Object.entries(config.baseline ?? {})) if (k in metrics) baseline[k] = Math.min(v, metrics[k]);
  return { ...config, baseline: sorted(baseline) };
}

/** Record growth of every ratcheted metric under `prefix`, with the reason, appended for good. */
export function raise(config, metrics, { prefix, who, why, when }) {
  if (!who || !why) throw new Error('a raise needs --who and --why: growth is never anonymous');
  const baseline = { ...config.baseline }, raised = {};
  for (const [k, v] of Object.entries(metrics)) {
    if (!k.startsWith(prefix) || UNRATCHETED.test(k) || v <= (baseline[k] ?? -1)) continue;
    raised[k] = [baseline[k] ?? null, v]; baseline[k] = v;
  }
  if (!Object.keys(raised).length) throw new Error(`nothing to raise under "${prefix}": no ratcheted metric there has grown`);
  return { ...config, baseline: sorted(baseline), raises: [...(config.raises ?? []), { when, who, why, raised }] };
}

/** The ratchet's memory: against the base commit's weight.json, raises[] is append-only, and any
 * recorded value or budget that rose must be covered (named, up to at least its new value) by an
 * entry added since. A budget of "none" is written `null` in the entry. */
export function history(head, base) {
  if (!base) return [];
  const old = base.raises ?? [], now = head.raises ?? [];
  if (JSON.stringify(now.slice(0, old.length)) !== JSON.stringify(old)) return ['weight.json raises[] is append-only: an entry recorded at the base was edited or removed'];
  const reasoned = {};
  for (const e of now.slice(old.length)) if (e.who && e.why && e.when) for (const [k, [, to]] of Object.entries(e.raised ?? {})) reasoned[k] = to ?? Infinity;
  const problems = [], unreasoned = (what, key, was, is) => { if (!(reasoned[key] >= (is ?? Infinity))) problems.push(`${what} rose ${was ?? 'unrecorded'} -> ${is ?? 'none'} without a raises[] entry (who, why, when)`); };
  for (const [k, v] of Object.entries(head.baseline ?? {})) if (v > (base.baseline?.[k] ?? -1)) unreasoned(`baseline.${k}`, k, base.baseline?.[k], v);
  for (const k of new Set([...Object.keys(base.budgets ?? {}), ...Object.keys(head.budgets ?? {})])) {
    const was = budgetFor(base.budgets, k), is = budgetFor(head.budgets, k);
    if (was !== null && (is ?? Infinity) > was) unreasoned(`budgets.${k}`, `budget:${k}`, was, is);
  }
  return problems;
}

/** Static dead weight: files in a skill that nothing reachable from its SKILL.md mentions by file
 * name. A test is live only if it names a live file, so a dead script takes its test down with it. */
export function dead(root, paths) {
  const out = [];
  const bySkill = Object.groupBy(paths.filter(p => CLASSES[0][1].test(p)), p => p.split('/')[1]);
  for (const files of Object.values(bySkill)) {
    const text = Object.fromEntries(files.map(p => [p, readFileSync(join(root, p), 'utf8')]));
    const names = p => new RegExp(`(^|[^\\w.-])${basename(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`);
    const isTest = p => /\.test\.[cm]?[jt]s$/.test(p);
    const live = new Set(files.filter(p => p.split('/').length === 3 && p.endsWith('/SKILL.md')));
    const spread = () => { for (const from of live) for (const p of files) if (!live.has(p) && !isTest(p) && names(p).test(text[from])) live.add(p); };
    spread();
    const source = [...live];
    for (const t of files.filter(isTest)) if (source.some(p => names(p).test(text[t]))) live.add(t);
    spread(); // what a live test needs (a fixture, a helper) is live too
    out.push(...files.filter(p => !live.has(p)));
  }
  return out.sort();
}

function table(rows, deadFiles, problems) {
  const cell = v => (v === null ? '-' : String(v));
  const w = k => Math.max(k.length, ...rows.map(r => cell(r[k]).length));
  const line = r => [r.metric.padEnd(w('metric')), ...['value', 'budget', 'baseline'].map(k => cell(r[k]).padStart(w(k))), r.verdict].join('  ');
  const out = ['weight in bytes (~tokens = bytes / 4)', line({ metric: 'metric', value: 'value', budget: 'budget', baseline: 'baseline', verdict: 'verdict' }), ...rows.map(line)];
  for (const p of deadFiles) out.push(`dead  ${p}  (nothing reachable from its SKILL.md names it)`);
  for (const p of problems) out.push(`history  ${p}`);
  const n = re => rows.filter(r => re.test(r.verdict)).length;
  const fail = rows.some(r => !r.ok) || deadFiles.length || problems.length;
  out.push(`weight: ${fail ? 'FAIL' : 'ok'} - ${n(/OVER/)} over budget, ${n(/GREW/)} grew, ${n(/UNRECORDED/)} unrecorded, ${deadFiles.length} dead, ${problems.length} history`);
  return out.join('\n');
}

function main(argv, root) {
  const flag = name => argv.includes(name), value = name => (flag(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const file = join(root, 'weight.json');
  const save = config => writeFileSync(file, JSON.stringify(config, null, 2).replace(/\[\s+(\S+),\s+(\S+)\s+\]/g, '[$1, $2]') + '\n');
  let config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  // The ledger's own size is `auto`, so rewriting it below never moves a ratcheted metric.
  const paths = listFiles(root), { skills, repo, metrics, largest } = measure(root, paths);
  if (flag('--raise')) save(config = raise(config, metrics, { prefix: value('--raise'), who: value('--who'), why: value('--why'), when: new Date().toISOString().slice(0, 10) }));
  if (flag('--update')) save(config = update(config, metrics));

  const ref = value('--base') ?? `origin/${process.env.GITHUB_BASE_REF || 'main'}`, problems = [];
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  let base = null;
  try { git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`); } catch { problems.push(`cannot read the ratchet's memory: ${ref} is not a commit here (fetch it, or pass --base <ref>)`); }
  if (!problems.length) try { base = JSON.parse(git('show', `${ref}:weight.json`)); } catch { /* no ledger at the base yet */ }
  problems.push(...history(config, base));

  const rows = judge(metrics, config), deadFiles = dead(root, paths);
  for (const r of rows) if (r.metric === 'repo/maxScript') r.verdict += ` (${largest})`;
  const ok = rows.every(r => r.ok) && !deadFiles.length && !problems.length;
  console.log(flag('--json') ? JSON.stringify({ ok, skills, repo, rows, dead: deadFiles, problems }, null, 2) : table(rows, deadFiles, problems));
  return ok ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try { process.exitCode = main(process.argv.slice(2), process.cwd()); } catch (e) { console.error(`weight: ${e.message}`); process.exitCode = 1; }
}
