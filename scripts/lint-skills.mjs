#!/usr/bin/env node
// Lint the published surface (skills/**) and the eval cases that prove it. Pure node, no deps; exit 1
// on any error. Every error reads `<path>[:<line>]: [<check id>] <message>`; the ids in CHECKS are
// stable, so a standard can cite them. `frontmatter-spec` is the Agent Skills specification
// (https://agentskills.io/specification) as its reference validator applies it
// (github.com/agentskills/agentskills, skills-ref/src/skills_ref/validator.py), so conforming needs
// no provider's CLI. Term lists and allowances live in lint.config.json, never here.
import { readFileSync, readdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHECKS = {
  'frontmatter-spec': 'SKILL.md opens with YAML frontmatter of one-line `key: value` pairs; name equals the folder and is 1-64 chars of a-z, 0-9 and single hyphens; description is 1-1024 chars with no angle brackets; no key outside frontmatterKeys',
  'description-trigger': 'the description says when to use the skill, not only what it does',
  'scope-boundary': 'the body starts with an H1, then a one-sentence purpose, and ends with a non-empty "When not to use" section',
  'neutral-terms': 'no file name or line under skills/** or evals/** names a provider, a provider\'s tool or a provider\'s config path (neutral.anyCase / neutral.exactCase); neutral.allow excuses listed terms in one named file: an adapter whose job is to drive that agent, or a word that only looks like a provider\'s',
  'eval-coverage': 'one eval case (a folder with prompt.md) holds both a fire grader (type: fired) and a scored outcome grader, and one near-miss case holds a type: not_fired grader; no grader folder without a prompt, no case.yaml',
  'links': 'relative links in SKILL.md and its references resolve, inside the skill folder',
  'flag-claims': 'the docs claim no --flag that no script of the skill accepts (allowedFlags excuses an external tool\'s flag)',
  'author-terms': 'nothing under skills/ or evals/ names the author or the author\'s other projects (forbiddenTerms, whole words)',
  'fixture-hermetic': 'no shell script of an eval case reaches the network',
};
// The spec's key set; lint.config.json frontmatterKeys narrows it.
const SPEC_KEYS = ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'];
const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TRIGGER_RE = /\buse when\s+\w/i;
// A command that reaches out, where a shell would run it (a transcript quoted in a heredoc is data), or any URL.
const NETWORK_RE = /(^|[;&|({`]|\b(then|do|else|if|while|until|exec|sudo|xargs|time|nohup|eval)\s)\s*(\w+=\S*\s+)*(curl|wget|npx|nc|ssh|scp|rsync|(npm|yarn|pnpm|bun)\s+(i|ci|install|add)|pip3?\s+(install|download)|(apt|apt-get|brew|gem|cargo|go)\s+(install|get)|git\s+(clone|fetch|pull|push|submodule|ls-remote)|gh\s+\w+|docker\s+(pull|run|build))\b|https?:\/\//;
const FLAG_RE = /(?<![\w!-])--[a-z][a-z0-9-]+/g;
const QUOTED_FLAG_RE = /['"](--[a-z][a-z0-9-]+)['"]/g;
// Pinned, not config-driven: an edited lint.config.json cannot point the author-term scan at
// .claude/, which may legitimately name the author and this repository.
const AUTHOR_SCAN_ROOTS = ['skills', 'evals'];

const err = (path, id, message, line) => `${path}${line ? `:${line}` : ''}: [${id}] ${message}`;
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A term as a whole word. Only letters extend a word, so CLAUDE_CONFIG_DIR and gpt4o still match. */
const whole = t => `${/^[a-z]/i.test(t) ? '(?<![A-Za-z])' : ''}${escapeRe(t)}${/[a-z]$/i.test(t) ? '(?![A-Za-z])' : ''}`;
const read = path => readFileSync(path, 'utf8');
const isDir = path => existsSync(path) && statSync(path).isDirectory();
const list = dir => (isDir(dir) ? readdirSync(dir).sort() : []);
function walk(dir, out = []) { for (const f of list(dir)) { const p = join(dir, f); isDir(p) ? walk(p, out) : out.push(p); } return out; }
/** [root-relative path, lines] of every file under root/<dirs>. A NUL byte excuses nothing. */
function* textFiles(root, dirs) {
  for (const dir of dirs) for (const file of walk(join(root, dir))) yield [file.slice(root.length + 1), read(file).split(/\r?\n/)];
}

/** true when `relPath` (root-relative, forward slashes) matches a glob (`*`/`**` = "anything",
 * including slashes) or a plain prefix from `patterns`. A bare literal matches only exactly or as a
 * directory prefix, so "evals/ledger.md" never also swallows "evals/ledger.md.bak". */
export function matchesExcludePath(relPath, patterns = []) {
  return patterns.some(p => {
    if (p.includes('*')) return new RegExp(`^${p.replace(/\*+/g, '*').split('*').map(escapeRe).join('.*')}$`).test(relPath);
    return relPath === p || relPath.startsWith(p.endsWith('/') ? p : `${p}/`);
  });
}

/** Top-level `key: value` pairs. fields = values with quotes stripped, raw = as written, nested =
 * keys that own indented lines, problems = lines no YAML mapping would accept, bodyLine = 1-based
 * line of the first body line. fields is null when the text does not open with a frontmatter block. */
export function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  if (!m) return { fields: null, body: text, bodyLine: 1 };
  const fields = {}, raw = {}, nested = [], problems = [];
  let last = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const kv = line.match(/^([^\s:][^:]*):(?:\s+(.*))?$/);
    if (/^\s/.test(line)) { if (last && !nested.includes(last)) nested.push(last); }
    else if (!kv) problems.push(`unparsable line "${line}"`);
    else {
      last = kv[1].trim();
      if (last in fields) problems.push(`duplicate key ${last}`);
      raw[last] = (kv[2] ?? '').trim();
      fields[last] = raw[last].replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return { fields, raw, nested, problems, body: text.slice(m[0].length), bodyLine: m[0].split(/\r?\n/).length };
}

function lintFrontmatter(at, folder, { fields, raw, nested, problems }, keys) {
  const out = [], bad = message => out.push(err(at, 'frontmatter-spec', message, 1));
  problems.forEach(bad);
  const extra = Object.keys(fields).filter(k => !keys.includes(k));
  if (extra.length) bad(`unexpected key(s) ${extra.join(', ')} (allowed: ${keys.join(', ')})`);
  for (const key of nested) if (key !== 'metadata') bad(`${key} must be a single-line value`);
  for (const [key, value] of Object.entries(raw)) {
    if (/^["']/.test(value)) { if (value.length < 2 || value.at(-1) !== value[0]) bad(`${key} has an unbalanced quote`); }
    else if (/: | #|:$|^[>|[{*&!%@`]|^- /.test(value)) bad(`${key} must be one line of plain text; quote it when it holds ": ", " #" or starts with a YAML indicator`);
  }
  const { name, description } = fields;
  if (!name) bad('name missing');
  else {
    if (name !== folder) bad(`name "${name}" must equal the folder name "${folder}"`);
    if (name.length > 64 || !NAME_RE.test(name)) bad(`name "${name}" must be 1-64 chars: lowercase letters, digits, single hyphens, none leading or trailing`);
  }
  if (!description) bad('description missing or empty');
  else {
    if (description.length > 1024) bad(`description is ${description.length} chars, longer than 1024`);
    if (/[<>]/.test(description)) bad('description contains angle brackets');
    if (!TRIGGER_RE.test(description)) out.push(err(at, 'description-trigger', 'description should say when to use the skill ("Use when ...")', 1));
  }
  return out;
}

/** Body lines with everything inside a code fence blanked to "```" and every HTML comment blanked:
 * a fenced heading or link is an example, and a commented one is not there. */
function prose(body) {
  let fenced = false;
  const shown = body.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ''));
  return shown.split(/\r?\n/).map(l => { const fence = /^\s*(```|~~~)/.test(l); if (fence) fenced = !fenced; return fence || fenced ? '```' : l; });
}

/** T1's boundary: what the skill is for in one sentence, and what it is not for. */
function lintScope(at, lines, bodyLine) {
  const blank = i => !lines[i].trim(), block = i => /^\s*(#+ |[-*+] |\d+\. |```|\||>)/.test(lines[i]);
  const bad = (message, i) => err(at, 'scope-boundary', message, bodyLine + i);
  const h1 = lines.findIndex(l => l.trim());
  if (h1 < 0 || !/^# \S/.test(lines[h1])) return [bad('the body must start with an H1 title', Math.max(h1, 0))];
  const out = [];
  let start = h1 + 1; while (start < lines.length && blank(start)) start++;
  let end = start; while (end < lines.length && !blank(end) && !block(end)) end++;
  const purpose = lines.slice(start, end).join(' ').trim().replace(/\b(e\.g|i\.e)\./gi, '$1');
  if (!purpose) out.push(bad('a one-sentence purpose must come directly under the H1', Math.min(start, lines.length - 1)));
  else if (!/[.!?][*_"')\]]*$/.test(purpose) || /[.!?]["')\]]?\s+[A-Z("'`[]/.test(purpose)) out.push(bad('the purpose under the H1 must be exactly one sentence', start));
  const section = lines.findIndex(l => /^##+\s+when not to use\b/i.test(l));
  if (section < 0) out.push(bad('missing a "## When not to use" section', h1));
  else {
    const level = lines[section].match(/^#+/)[0].length, rest = lines.slice(section + 1);
    const next = rest.findIndex(l => l.match(/^(#+)\s/)?.[1].length <= level);
    if (!rest.slice(0, next < 0 ? rest.length : next).some(l => l.trim() && !/^#+\s/.test(l))) out.push(bad('the "When not to use" section is empty', section));
    else if (next >= 0) out.push(bad('the "When not to use" section must be the last section', section + 1 + next));
  }
  return out;
}

/** D2's proof: a case where the skill fires AND its outcome is scored, plus a near-miss case where
 * it must stay out. A fire grader alone scores nothing; an outcome grader alone proves no skill. */
function lintEvalCoverage(root, folder) {
  const dir = join(root, 'evals', folder);
  let positive = false, nearMiss = false;
  const out = [], at = `evals/${folder}`;
  for (const c of list(dir)) {
    const types = list(join(dir, c, 'graders')).filter(f => f.endsWith('.md')).map(f => parseFrontmatter(read(join(dir, c, 'graders', f))).fields ?? {});
    if (existsSync(join(dir, c, 'case.yaml'))) out.push(err(`${at}/${c}/case.yaml`, 'eval-coverage', 'nothing reads case.yaml: runs, max_turns and timeout_seconds go in the frontmatter of prompt.md'));
    if (!existsSync(join(dir, c, 'prompt.md'))) { if (types.length) out.push(err(`${at}/${c}`, 'eval-coverage', 'graders but no prompt.md: nothing runs this folder')); continue; }
    const miss = types.some(g => g.type === 'not_fired');
    nearMiss ||= miss;
    positive ||= !miss && types.some(g => g.type === 'fired') && types.some(g => g.type && g.type !== 'fired');
  }
  if (!positive) out.push(err(at, 'eval-coverage', 'no eval case with a fire grader (type: fired) and a scored outcome grader'));
  if (!nearMiss) out.push(err(at, 'eval-coverage', 'no near-miss case (a case whose graders include type: not_fired — a request the skill must leave alone)'));
  return out;
}

/** A SKILL.md or references/*.md must not claim a `--flag` its own scripts do not accept. Docs-only
 * tokens fail unless listed in config.allowedFlags[<skill>] — for flags of external tools. */
function lintFlagClaims(dir, folder, config) {
  const allowed = new Set(config.allowedFlags?.[folder] ?? []);
  const docs = [join(dir, 'SKILL.md'), ...list(join(dir, 'references')).filter(f => f.endsWith('.md')).map(f => join(dir, 'references', f))];
  const claimed = new Set(docs.flatMap(f => read(f).match(FLAG_RE) ?? []));
  const accepted = new Set(walk(join(dir, 'scripts')).filter(f => !/\.test\.\w+$/.test(f)).flatMap(f => [...read(f).matchAll(QUOTED_FLAG_RE)].map(m => m[1])));
  return [...claimed].filter(flag => !accepted.has(flag) && !allowed.has(flag))
    .map(flag => err(`skills/${folder}`, 'flag-claims', `docs claim ${flag}, but no script under scripts/** accepts it (implement it, drop the claim, or list an external tool's flag in lint.config.json allowedFlags.${folder})`));
}

function lintSkill(root, folder, config = {}) {
  const dir = join(root, 'skills', folder), at = `skills/${folder}/SKILL.md`;
  if (!existsSync(join(dir, 'SKILL.md'))) return [err(`skills/${folder}`, 'frontmatter-spec', 'missing SKILL.md')];
  const fm = parseFrontmatter(read(join(dir, 'SKILL.md')));
  if (!fm.fields) return [err(at, 'frontmatter-spec', 'no YAML frontmatter (the file must open with a --- block)', 1)];
  const lines = prose(fm.body);
  const out = [...lintFrontmatter(at, folder, fm, config.frontmatterKeys ?? SPEC_KEYS), ...lintScope(at, lines, fm.bodyLine)];
  const links = (from, name, lines, first) => lines.forEach((line, i) => {
    for (const [, link] of line.matchAll(/\]\((?![a-z][a-z0-9+.-]*:|#)([^)\s]+)(?:\s+"[^"]*")?\)/gi)) {
      const target = join(from, link.split('#')[0]);
      // a link that leaves the skill folder resolves here and breaks once the skill is installed
      if (isAbsolute(link) || relative(dir, target).startsWith('..') || !existsSync(target)) out.push(err(name, 'links', `broken link ${link}`, first + i));
    }
  });
  links(dir, at, lines, fm.bodyLine);
  for (const f of list(join(dir, 'references')).filter(f => f.endsWith('.md'))) links(join(dir, 'references'), `skills/${folder}/references/${f}`, prose(read(join(dir, 'references', f))), 1);
  return [...out, ...lintEvalCoverage(root, folder), ...lintFlagClaims(dir, folder, config)];
}

/** T3: a skill works with any agent, and its cases' prompts are printed as its usage examples.
 * anyCase terms match in any letter case, exactCase terms as written; both as whole words, in file
 * names as well as lines, with or without code and emphasis marks. An allowance excuses listed terms
 * in ONE existing file under skills/ (no globs), and one that excuses nothing is itself an error,
 * so the hole closes when it is no longer used. */
function lintNeutral(root, config = {}) {
  const { anyCase = [], exactCase = [], allow = {} } = config.neutral ?? {};
  const patterns = [[anyCase, 'gi'], [exactCase, 'g']].filter(([terms]) => terms.length).map(([terms, flags]) => new RegExp(terms.map(whole).join('|'), flags));
  const out = [], used = new Set(), key = (path, term) => `${path}\0${term.toLowerCase()}`;
  const allowed = new Set(Object.entries(allow).flatMap(([path, terms]) => [].concat(terms).map(t => key(path, t))));
  for (const [path, lines] of patterns.length ? textFiles(root, AUTHOR_SCAN_ROOTS) : []) if (!matchesExcludePath(path, config.lintExcludePaths)) [path, ...lines].forEach((line, i) => {
    for (const hit of new Set(patterns.flatMap(re => [...(line.match(re) ?? []), ...(line.replace(/[`*]/g, '').match(re) ?? [])]))) {
      if (allowed.has(key(path, hit))) used.add(key(path, hit));
      else out.push(err(path, 'neutral-terms', `provider-bound term "${hit}"`, i));
    }
  });
  for (const [path, terms] of Object.entries(allow)) {
    const file = join(root, path), bad = message => out.push(err('lint.config.json', 'neutral-terms', message));
    if (!/^skills\/[^*]+$/.test(path) || !existsSync(file) || isDir(file)) bad(`neutral.allow "${path}" must name one existing file under skills/ (no globs, no directories)`);
    else if (!Array.isArray(terms)) bad(`neutral.allow "${path}" must list its terms in an array`);
    else for (const t of terms) if (!used.has(key(path, t))) bad(`allowance "${t}" for ${path} matches nothing there — remove it`);
  }
  return out;
}

/** Skills must not be tied to their author. `config.lintExcludePaths` (globs or plain prefixes)
 * carves out generated run evidence only — a real eval case is never excludable this way. */
function lintAuthorTerms(root, config = {}) {
  const terms = config.forbiddenTerms ?? [];
  if (!terms.length) return [];
  const re = new RegExp(terms.map(whole).join('|'), 'i'), out = [];
  for (const [path, lines] of textFiles(root, AUTHOR_SCAN_ROOTS)) {
    if (matchesExcludePath(path, config.lintExcludePaths)) continue;
    lines.forEach((line, i) => { const m = line.match(re); if (m) out.push(err(path, 'author-terms', `forbidden term "${m[0]}"`, i + 1)); });
  }
  return out;
}

/** An eval that needs the network is an eval that fails inside a sandbox. */
function lintFixtureNetwork(root) {
  const out = [];
  for (const [path, lines] of textFiles(root, ['evals'])) {
    if (!path.endsWith('.sh')) continue;
    lines.forEach((line, i) => {
      if (lines[i - 1]?.endsWith('\\')) return; // judged with the line it continues
      let whole = line, j = i; while (whole.endsWith('\\') && ++j < lines.length) whole = whole.slice(0, -1) + lines[j];
      if (!whole.trim().startsWith('#') && NETWORK_RE.test(whole.trim())) out.push(err(path, 'fixture-hermetic', `${path.split('/').pop()} reaches the network ("${whole.trim()}")`, i + 1));
    });
  }
  return out;
}

export function lintAll(root) {
  const cfgPath = join(root, 'lint.config.json');
  const config = existsSync(cfgPath) ? JSON.parse(read(cfgPath)) : {};
  const skills = list(join(root, 'skills')).filter(d => isDir(join(root, 'skills', d)));
  if (!skills.length) return [err('skills', 'frontmatter-spec', `no skill found under ${join(root, 'skills')} — run from the repository root`)];
  return [...skills.flatMap(s => lintSkill(root, s, config)), ...lintNeutral(root, config), ...lintAuthorTerms(root, config), ...lintFixtureNetwork(root)];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const errors = lintAll(process.cwd());
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('skills lint: ok');
}
