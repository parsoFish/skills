import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintAll, matchesExcludePath, parseFrontmatter, CHECKS } from '../scripts/lint-skills.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FM = 'name: demo\ndescription: Does a thing. Use when the user asks for the thing.';
const BODY = '# Demo\n\nTurns one thing into another.\n\n## When not to use\n\nFor anything else.\n';
const FIRED = '---\ntype: fired\n---\nfired\n';
const OUTCOME = '---\ntype: file_exists\npath: out.md\n---\nmade\n';
const NOT_FIRED = '---\ntype: not_fired\n---\nout of scope\n';

/** A temp repo holding one conformant skill `demo` with a positive and a near-miss case. `files`
 * (root-relative path -> content, or null to leave a default out) overrides or adds anything. */
const made = [];
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));
const scratch = () => made[made.push(mkdtempSync(join(tmpdir(), 'lint-'))) - 1];

function repo(files = {}, config = {}) {
  const root = scratch();
  const all = {
    'lint.config.json': JSON.stringify(config),
    'skills/demo/SKILL.md': `---\n${FM}\n---\n${BODY}`,
    'evals/demo/does-it/prompt.md': 'p',
    'evals/demo/does-it/graders/fired.md': FIRED,
    'evals/demo/does-it/graders/outcome.md': OUTCOME,
    'evals/demo/stays-out/prompt.md': 'q',
    'evals/demo/stays-out/graders/stays-out.md': NOT_FIRED,
    ...files,
  };
  for (const [p, content] of Object.entries(all)) {
    if (content === null) continue;
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), content);
  }
  return root;
}
const skillMd = (fm = FM, body = BODY) => ({ 'skills/demo/SKILL.md': `---\n${fm}\n---\n${body}` });
const has = (errors, id, re) => errors.some(e => e.includes(`[${id}]`) && re.test(e));

test('a conformant skill passes every check, and every check id is documented', () => {
  assert.deepEqual(lintAll(repo()), []);
  for (const [id, text] of Object.entries(CHECKS)) assert.ok(/^[a-z-]+$/.test(id) && text.length > 10, id);
});

test('every error is "<path>[:line]: [<known check id>] <message>"', () => {
  const errors = lintAll(repo({ ...skillMd('name: Other\nallowed-tools: Read', 'no title\n'), 'evals/demo/does-it/graders/fired.md': null, 'skills/demo/x.md': 'Ask Claude.\n' },
    { neutral: { anyCase: ['claude'] } }));
  assert.ok(errors.length >= 5, errors.join('\n'));
  for (const e of errors) {
    const m = /^[\w./-]+(:\d+)?: \[([a-z-]+)\] \S/.exec(e);
    assert.ok(m && CHECKS[m[2]], `malformed or unknown id: ${e}`);
  }
});

test('parseFrontmatter reads top-level keys, strips quotes, and reports where the body starts', () => {
  const fm = parseFrontmatter('---\nname: a\ndescription: "Use when x"\nmetadata:\n  internal: true\n---\nbody');
  assert.deepEqual(fm.fields, { name: 'a', description: 'Use when x', metadata: '' });
  assert.equal(fm.raw.description, '"Use when x"');
  assert.deepEqual(fm.nested, ['metadata']);
  assert.equal(fm.bodyLine, 7);
  assert.equal(parseFrontmatter('no frontmatter').fields, null);
});

// The Agent Skills specification's frontmatter rules (agentskills.io/specification) plus the two
// things its reference validators add: a closed key set and no angle brackets in the description.
test('frontmatter-spec: name, description and the key set follow the Agent Skills spec', () => {
  const cases = [
    ['name: other\ndescription: Use when needed.', /must equal the folder name/],
    ['name: Demo\ndescription: Use when needed.', /lowercase letters, digits, single hyphens/],
    ['description: Use when needed.', /name missing/],
    ['name: demo', /description missing/],
    [`name: demo\ndescription: Use when ${'x'.repeat(1024)}`, /longer than 1024/],
    ['name: demo\ndescription: Use when <b>fancy</b>', /angle brackets/],
    ['name: demo\ndescription: Use when asked: now', /quote it/],
    ['name: demo\ndescription: >\n  Use when folded.', /quote it|single-line/],
    [`${FM}\ncontext: fork\nmodel: big`, /unexpected key\(s\) context, model/],
    [`${FM}\nmodel2: big\n"context": fork\nx.y: 1`, /unexpected key\(s\) model2, "context", x\.y/],
    ['name:demo\ndescription: Use when needed.', /unparsable line "name:demo"/],
    [`${FM}\nname: demo`, /duplicate key name/],
    ['name: demo\ndescription: "Use when asked', /unbalanced quote/],
    ['name: demo\ndescription: Use when asked:', /quote it/],
    ['name: demo\ndescription: - Use when asked', /quote it/],
  ];
  for (const [fm, re] of cases) assert.ok(has(lintAll(repo(skillMd(fm))), 'frontmatter-spec', re), `${fm} -> ${re}`);
  // The spec's own optional keys pass by default; lint.config.json frontmatterKeys narrows the set.
  const optional = `${FM}\nlicense: MIT\ncompatibility: Requires git\nallowed-tools: Read Grep\nmetadata:\n  internal: true`;
  assert.deepEqual(lintAll(repo(skillMd(optional))), []);
  const narrowed = lintAll(repo(skillMd(optional), { frontmatterKeys: ['name', 'description', 'license'] }));
  assert.ok(has(narrowed, 'frontmatter-spec', /unexpected key\(s\) compatibility, allowed-tools, metadata \(allowed: name, description, license\)/), narrowed.join('\n'));
  assert.ok(has(lintAll(repo(skillMd(`${FM}\nlicense:\n  name: MIT`))), 'frontmatter-spec', /license must be a single-line value/));
  for (const name of ['-demo', 'demo-', 'de--mo', 'x'.repeat(65)]) {
    const errors = lintAll(repo({ 'skills/demo/SKILL.md': null, [`skills/${name}/SKILL.md`]: `---\nname: ${name}\ndescription: Use when needed.\n---\n${BODY}` }));
    assert.ok(has(errors, 'frontmatter-spec', /1-64 chars/), name);
  }
  assert.ok(has(lintAll(repo({ 'skills/demo/SKILL.md': '# no frontmatter\n' })), 'frontmatter-spec', /no YAML frontmatter/));
  assert.ok(has(lintAll(repo({ 'skills/demo/SKILL.md': null, 'skills/demo/notes.md': 'x' })), 'frontmatter-spec', /missing SKILL\.md/));
});

test('description-trigger: the description says when to use the skill', () => {
  assert.ok(has(lintAll(repo(skillMd('name: demo\ndescription: Helps with things.'))), 'description-trigger', /when to use/));
  for (const hollow of ['trigger', 'Does a thing. Use when.', 'Use this.']) assert.ok(has(lintAll(repo(skillMd(`name: demo\ndescription: ${hollow}`))), 'description-trigger', /when to use/), hollow);
});

test('scope-boundary: one-sentence purpose under the H1 and a non-empty "When not to use" section', () => {
  const cases = [
    ['Intro first.\n\n# Demo\n', /must start with an H1/],
    ['# Demo\n\n## Steps\n\n1. x\n\n## When not to use\n\nNever.\n', /directly under the H1/],
    ['# Demo\n\n- a list\n\n## When not to use\n\nNever.\n', /directly under the H1/],
    ['# Demo\n\nDoes one thing. Also does another thing.\n\n## When not to use\n\nNever.\n', /exactly one sentence/],
    ['# Demo\n\nDoes one thing\n\n## When not to use\n\nNever.\n', /exactly one sentence/],
    ['# Demo\n\nDoes one thing.\n\n## Steps\n\n1. x\n', /missing a "## When not to use" section/],
    ['# Demo\n\nDoes one thing.\n\n## When not to use\n\n## Steps\n\n1. x\n', /"When not to use" section is empty/],
    ['# Demo\n\nDoes one thing.\n\n```md\n## When not to use\n\nNever.\n```\n', /missing a "## When not to use" section/],
    ['# Demo\n\n```\nDoes one thing.\n```\n\n## When not to use\n\nNever.\n', /directly under the H1/],
    ['# Demo\n\nHandles CSV, TSV, etc. Also deletes files.\n\n## When not to use\n\nNever.\n', /exactly one sentence/],
    ['# Demo\n\nDoes one thing.\n\n## When not to use\n\n<!-- todo -->\n', /"When not to use" section is empty/],
    ['# Demo\n\nDoes one thing.\n\n## When not to use\n\n### Later\n', /"When not to use" section is empty/],
    ['# Demo\n\nDoes one thing.\n\n<!--\n## When not to use\n\nNever.\n-->\n', /missing a "## When not to use" section/],
    ['# Demo\n\nDoes one thing.\n\n## When not to use\n\nNever.\n\n## Steps\n\n1. x\n', /must be the last section/],
  ];
  for (const [body, re] of cases) assert.ok(has(lintAll(repo(skillMd(FM, body))), 'scope-boundary', re), `${JSON.stringify(body)} -> ${re}`);
  const wrapped = '# Demo\n\nTurns `a.b` files (v1.2, e.g. Excel exports) into tables,\nwrapped over two lines.\n\n### When NOT to use\n\n- other formats\n';
  assert.deepEqual(lintAll(repo(skillMd(FM, wrapped))), []);
  assert.deepEqual(lintAll(repo(skillMd(FM, '# Demo\nDoes one thing.\n## When not to use\n- other things\n'))), [], 'blank lines between blocks are optional');
  assert.deepEqual(lintAll(repo(skillMd(FM, '# Demo\n\n**Makes a "plan."**\n\n## When not to use\n\n### Other formats\n\nUse something else.\n'))), [], 'closing emphasis or quotes, and a section that opens with a subheading');
  assert.match(lintAll(repo(skillMd(FM, '# Demo\n\nOne. Two.\n\n## When not to use\n\nNever.\n')))[0], /^skills\/demo\/SKILL\.md:7: /, 'line numbers count the frontmatter');
});

test('eval-coverage: only what the runner would run counts as a case', () => {
  const positive = /no eval case with a fire grader \(type: fired\) and a scored outcome grader/;
  const noPrompt = lintAll(repo({ 'evals/demo/does-it/prompt.md': null }));
  assert.ok(has(noPrompt, 'eval-coverage', positive), 'graders without a prompt are never measured, so they prove nothing');
  assert.ok(noPrompt.includes('evals/demo/does-it: [eval-coverage] graders but no prompt.md: nothing runs this folder'));
  assert.ok(has(lintAll(repo({ 'evals/demo/does-it/graders/fired.md': '---\ntype: tool_used\ntool: Skill\n---\nfired\n' })), 'eval-coverage', positive), 'one client\'s tool name is not the fire indicator');
  assert.ok(lintAll(repo({ 'evals/demo/does-it/case.yaml': 'runs: 3\n' })).includes('evals/demo/does-it/case.yaml: [eval-coverage] nothing reads case.yaml: runs, max_turns and timeout_seconds go in the frontmatter of prompt.md'));
});

test('eval-coverage: a fire grader plus a scored outcome grader in one case, and a near-miss case', () => {
  const positive = /no eval case with a fire grader .* and a scored outcome grader/, nearMiss = /no near-miss case/;
  const none = lintAll(repo({ 'evals/demo/does-it/graders/fired.md': null, 'evals/demo/does-it/graders/outcome.md': null, 'evals/demo/stays-out/graders/stays-out.md': null }));
  assert.ok(has(none, 'eval-coverage', positive) && has(none, 'eval-coverage', nearMiss));
  assert.ok(has(lintAll(repo({ 'evals/demo/does-it/graders/outcome.md': null })), 'eval-coverage', positive), 'a fire grader alone scores nothing');
  assert.ok(has(lintAll(repo({ 'evals/demo/does-it/graders/fired.md': null })), 'eval-coverage', positive), 'an outcome grader alone does not prove the skill fired');
  const split = lintAll(repo({ 'evals/demo/does-it/graders/outcome.md': null, 'evals/demo/other/graders/outcome.md': OUTCOME }));
  assert.ok(has(split, 'eval-coverage', positive), 'both graders must be in the same case');
  const noMiss = lintAll(repo({ 'evals/demo/stays-out/graders/stays-out.md': null }));
  assert.ok(has(noMiss, 'eval-coverage', nearMiss) && !has(noMiss, 'eval-coverage', positive));
  const oneCase = lintAll(repo({ 'evals/demo/does-it/prompt.md': null, 'evals/demo/does-it/graders/fired.md': null, 'evals/demo/does-it/graders/outcome.md': null,
    'evals/demo/stays-out/graders/fired.md': FIRED, 'evals/demo/stays-out/graders/outcome.md': OUTCOME }));
  assert.ok(has(oneCase, 'eval-coverage', positive) && !has(oneCase, 'eval-coverage', nearMiss), 'a near-miss case has no without-skill run, so it cannot also be the measured delta');
});

const NEUTRAL = { neutral: { anyCase: ['claude', 'gpt'], exactCase: ['Skill tool', 'Read tool', 'TodoWrite', '.cursor/'] } };

test('neutral-terms: provider names, tool names and config paths anywhere under skills/**, with file and line', () => {
  const errors = lintAll(repo({
    ...skillMd(FM, `${BODY}\nAsk Claude to load it with the Skill tool.\n`),
    'skills/demo/references/notes.md': 'Read CLAUDE.md first.\nThen GPT-4 checks it.\n',
    'skills/demo/scripts/run.mjs': "const home = '.claude/skills';\ntodo('TodoWrite');\n",
    'skills/demo/assets/style.css': 'a { cursor: pointer }\n/* see .cursor/rules */\n',
    'skills/demo/references/env.md': 'Set CLAUDE_CONFIG_DIR, then call gpt4o.\n',
    'skills/demo/references/for-claude.md': 'x\n',
  }, NEUTRAL));
  const expected = [
    ['skills/demo/SKILL.md:13', 'Claude'], ['skills/demo/SKILL.md:13', 'Skill tool'],
    ['skills/demo/references/notes.md:1', 'CLAUDE'], ['skills/demo/references/notes.md:2', 'GPT'],
    ['skills/demo/scripts/run.mjs:1', 'claude'], ['skills/demo/scripts/run.mjs:2', 'TodoWrite'],
    ['skills/demo/assets/style.css:2', '.cursor/'],
    ['skills/demo/references/env.md:1', 'CLAUDE'], ['skills/demo/references/env.md:1', 'gpt'],
    ['skills/demo/references/for-claude.md', 'claude'],
  ];
  for (const [at, term] of expected) assert.ok(errors.includes(`${at}: [neutral-terms] provider-bound term "${term}"`), `${at} ${term}\n${errors.join('\n')}`);
  assert.equal(errors.length, expected.length, errors.join('\n'));
});

test('neutral-terms: whole words only, and exactCase is case-sensitive', () => {
  const root = repo({ 'skills/demo/references/notes.md': 'An unclaudelike egpt word; the skill tool; a todowrite; cursor: pointer.\n' }, NEUTRAL);
  assert.deepEqual(lintAll(root), []);
});

test('neutral-terms: markup, a NUL byte and the eval cases hide nothing; tool-written evidence is not scanned', () => {
  const errors = lintAll(repo({
    'skills/demo/references/notes.md': 'Use the `Read` tool and the **Skill** tool.\n',
    'skills/demo/assets/logo.bin': 'claude\0\0',
    'evals/demo/does-it/prompt.md': 'Ask Claude to do it.',
    'evals/attest/demo.json': '{ "claude/claude-x": {} }',
  }, { ...NEUTRAL, lintExcludePaths: ['evals/attest/**'] }));
  assert.deepEqual(errors, [
    'skills/demo/assets/logo.bin:1: [neutral-terms] provider-bound term "claude"',
    'skills/demo/references/notes.md:1: [neutral-terms] provider-bound term "Read tool"',
    'skills/demo/references/notes.md:1: [neutral-terms] provider-bound term "Skill tool"',
    'evals/demo/does-it/prompt.md:1: [neutral-terms] provider-bound term "Claude"',
  ], 'a prompt is printed in the catalog as a usage example');
});

test('neutral-terms: an allowance names one existing file and the exact terms; it is not a blanket hole', () => {
  const files = { 'skills/demo/scripts/adapters.mjs': "export const A = { claude: { bin: 'claude' } };\n// gpt later\n" };
  const allow = a => ({ neutral: { ...NEUTRAL.neutral, allow: a } });
  assert.deepEqual(lintAll(repo(files, allow({ 'skills/demo/scripts/adapters.mjs': ['claude', 'gpt'] }))), []);
  const partial = lintAll(repo(files, allow({ 'skills/demo/scripts/adapters.mjs': ['claude'] })));
  assert.deepEqual(partial, ['skills/demo/scripts/adapters.mjs:2: [neutral-terms] provider-bound term "gpt"'], 'a term not listed still fails');
  const other = lintAll(repo({ ...files, 'skills/demo/scripts/other.mjs': '// claude\n' }, allow({ 'skills/demo/scripts/adapters.mjs': ['claude', 'gpt'] })));
  assert.equal(other.length, 1, 'the allowance covers its own file only');
  for (const path of ['skills/demo/scripts/*.mjs', 'skills/demo/scripts', 'skills/demo/scripts/gone.mjs', 'evals/demo/does-it/prompt.md']) {
    assert.ok(has(lintAll(repo(files, allow({ [path]: ['claude'] }))), 'neutral-terms', /must name one existing file under skills\//), path);
  }
  const stale = lintAll(repo(files, allow({ 'skills/demo/scripts/adapters.mjs': ['claude', 'gpt', 'TodoWrite'] })));
  assert.ok(has(stale, 'neutral-terms', /allowance "TodoWrite" .* matches nothing/), stale.join('\n'));
  assert.ok(has(lintAll(repo(files, allow({ 'skills/demo/scripts/adapters.mjs': 'claude' }))), 'neutral-terms', /must list its terms/));
});

test('links: relative links in SKILL.md resolve inside the skill folder; code fences and other schemes are not links', () => {
  const body = `${BODY}\nSee [ref](references/missing.md), [titled](references/gone.md "T"), [out](../../lint.config.json),\n[ok](references/here.md#part), [web](https://example.com) and [mail](mailto:a@b.c).\n\n\`\`\`md\n[example](path/to/file.md)\n\`\`\`\n`;
  const errors = lintAll(repo({ ...skillMd(FM, body), 'skills/demo/references/here.md': 'x' }));
  assert.deepEqual(errors, ['references/missing.md', 'references/gone.md', '../../lint.config.json'].map(l => `skills/demo/SKILL.md:13: [links] broken link ${l}`));
  const deep = lintAll(repo({ ...skillMd(FM, `${BODY}\nSee [ref](references/here.md).\n`), 'skills/demo/references/here.md': 'See [gone](gone.md), [up](../SKILL.md) and [out](../../other/SKILL.md).\n' }));
  assert.deepEqual(deep, ['gone.md', '../../other/SKILL.md'].map(l => `skills/demo/references/here.md:1: [links] broken link ${l}`), 'a reference is held to the same rule');
});

test('flag-claims: docs may not claim a --flag no script accepts, unless allowedFlags names it', () => {
  const files = { ...skillMd(FM, `${BODY}\nRun it with --fast or --slow or --ghost or --help. <!--note-->\n`), 'skills/demo/scripts/run.mjs': "if (args.includes('--fast')) go();\n", 'skills/demo/scripts/run.py': 'p.add_argument("--slow")\n' };
  const errors = lintAll(repo(files, { allowedFlags: { demo: ['--help'] } }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^skills\/demo: \[flag-claims\] docs claim --ghost/);
});

test('author-terms: whole words, reported with file and line, case-insensitive, in skills/ and evals/ only', () => {
  const root = repo({
    'skills/demo/references/notes.md': 'Works great on Acme Corp repos.\nAn acme corporation is another matter.\n',
    'evals/demo/does-it/prompt.md': 'Document the acme corp repo.\n',
    'evals/attest/x.json': '{"plugin": "acme corp skills"}\n',
    '.claude/skills/s/SKILL.md': 'Acme Corp lives here.\n',
  }, { forbiddenTerms: ['acme corp'], lintExcludePaths: ['evals/attest/**'], scan: ['.claude/skills'] });
  assert.deepEqual(lintAll(root).sort(), [
    'evals/demo/does-it/prompt.md:1: [author-terms] forbidden term "acme corp"',
    'skills/demo/references/notes.md:1: [author-terms] forbidden term "Acme Corp"',
  ]);
});

test('matchesExcludePath supports plain path prefixes and */** globs', () => {
  assert.equal(matchesExcludePath('evals/attest/x.json', ['evals/attest/**']), true);
  assert.equal(matchesExcludePath('evals/attest/x.json', ['evals/attest/']), true);
  assert.equal(matchesExcludePath('evals/ledger.md', ['evals/ledger.md']), true);
  assert.equal(matchesExcludePath('evals/ledger.md.bak', ['evals/ledger.md']), false);
  assert.equal(matchesExcludePath('evals/gate-eval-2.json', ['evals/gate-eval*.json']), true);
  assert.equal(matchesExcludePath('evals/architecture/c1/prompt.md', ['evals/attest/**', 'evals/results/**']), false);
});

test('fixture-hermetic: a fixture.sh that reaches the network is reported; a comment is not', () => {
  const errors = lintAll(repo({ 'evals/demo/does-it/fixture.sh': 'set -e\n# see https://example.com\nnpm install left-pad\nnpx -y cowsay\ngit init -q\n' }));
  assert.deepEqual(errors.map(e => e.split(' [fixture-hermetic] ')[0]), ['evals/demo/does-it/fixture.sh:3:', 'evals/demo/does-it/fixture.sh:4:']);
  const reach = ['yarn add left-pad', 'pnpm add left-pad', 'npm  install left-pad', 'npm add left-pad', 'bun add left-pad', 'apt-get install -y jq', 'pip download requests', 'go get example.com/x',
    'cargo install ripgrep', 'git submodule update --init', 'git ls-remote origin', 'gh repo clone a/b', 'docker pull alpine', 'nc example.com 80', 'ssh host true', 'cu\\\nrl example.com'];
  for (const line of reach) assert.equal(lintAll(repo({ 'evals/demo/does-it/fixture.sh': `set -e\n${line}\n` })).filter(e => e.includes('[fixture-hermetic]')).length, 1, line);
  assert.equal(lintAll(repo({ 'evals/demo/does-it/setup/helper.sh': 'wget example.com/x\n' })).length, 1, 'a script the fixture calls is held to the same rule');
  const offline = 'set -e\ngit init -q\ngit add -A && git commit -qm base\nnpm run check\nnode build.mjs\n';
  assert.deepEqual(lintAll(repo({ 'evals/demo/does-it/fixture.sh': offline })), [], 'local git and a repository\'s own scripts are not the network');
});

test('the CLI fails where there is nothing to lint, and from a path that needs URL encoding', () => {
  const dir = join(scratch(), 'with space');
  mkdirSync(dir);
  copyFileSync(join(ROOT, 'scripts', 'lint-skills.mjs'), join(dir, 'lint-skills.mjs'));
  const r = spawnSync(process.execPath, [join(dir, 'lint-skills.mjs')], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /^skills: \[frontmatter-spec\] no skill found/);
  const ok = spawnSync(process.execPath, [join(dir, 'lint-skills.mjs')], { cwd: repo(), encoding: 'utf8' });
  assert.deepEqual([ok.status, ok.stdout], [0, 'skills lint: ok\n']);
});

test('this repository\'s lint.config.json: closed key set, term lists, and only exact-file allowances', () => {
  const config = JSON.parse(readFileSync(join(ROOT, 'lint.config.json'), 'utf8'));
  assert.deepEqual(config.frontmatterKeys, ['name', 'description', 'license']);
  for (const term of ['claude', 'anthropic', 'openai', 'gemini', 'codex', 'copilot']) assert.ok(config.neutral.anyCase.includes(term), term);
  for (const term of ['Skill tool', 'Task tool', 'TodoWrite', '.cursor/']) assert.ok(config.neutral.exactCase.includes(term), term);
  for (const path of Object.keys(config.neutral.allow ?? {})) assert.match(path, /^skills\/[^*]+\.[a-z]+$/, 'an allowance names one file');
});
