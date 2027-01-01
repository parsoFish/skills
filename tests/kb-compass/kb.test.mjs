// The kb command end to end, on small knowledge bases built in a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KB = fileURLToPath(new URL('../../skills/kb-compass/scripts/kb.mjs', import.meta.url));

function base(t, tree) {
  const root = mkdtempSync(join(tmpdir(), 'kb-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(tree)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  const kb = (...args) => spawnSync('node', [KB, ...args], { cwd: root, encoding: 'utf8' });
  const facts = (...args) => JSON.parse(kb('check', '--json', ...args).stdout);
  return { root, kb, facts, at: path => join(root, path), write: (path, text) => writeFileSync(join(root, path), text) };
}
const note = (ref, words, claim = 'A fact.') => `# Note\n\n${claim}[^1]\n\n[^1]: ${ref} "${words}"\n`;

test('check: a quote still in its source is backed, and a changed value is reported with what it reads now', t => {
  const { kb, write } = base(t, { 'notes/a.md': note('conf.yml', 'max_mb: 20', 'Uploads stop at 20 MB.'), 'conf.yml': 'name: x\nmax_mb: 20\n' });
  const ok = kb('check');
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /^1 quoted fact in 1 document: 1 backed, 0 need attention$/m);
  write('conf.yml', 'name: x\nmax_mb: 50\n');
  const bad = kb('check');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^CHANGED {2}notes\/a\.md:5\n {2}says: Uploads stop at 20 MB\.\n {2}evidence: conf\.yml "max_mb: 20"\n {2}now reads: max_mb: 50$/m);
});

test('check: a longer number, a decimal or a longer word is not the quoted one', t => {
  for (const [words, source] of [['DELAY = 0', 'DELAY = 0.5'], ['limit: 10', 'limit: 100'], ['100 users', 'up to 1,100 users'], ['retry', 'retrying']]) {
    assert.equal(base(t, { 'n.md': note('s.py', words), 's.py': source }).facts()[0].status, 'changed', `${words} in ${source}`);
  }
  for (const [words, source] of [['limit: 10', 'limit: 10.'], ['a  b', 'a\n   b'], ['f(x)', 'return f(x);'], ['$5 per user', 'It is $5 per user, monthly']]) {
    assert.equal(base(t, { 'n.md': note('s.py', words), 's.py': source }).facts()[0].status, 'backed', `${words} in ${source}`);
  }
  assert.deepEqual(Object.values(base(t, { 'n.md': note('s.yml', 't: 30'), 's.yml': 'a:\n t: 30\nb:\n t: 30' }).facts()[0]).slice(-2), ['unreadable', 'those words are there more than once: quote more']);
});

test('check: a renamed file is found by the quoted words, however short, unless two files hold them', t => {
  const { at, facts, kb, write } = base(t, { 'n.md': note('conf/mail.yml', 'workers: 14'), 'conf/mail.yml': 'workers: 14\n', 'conf/b.yml': 'workers: 3\n' });
  renameSync(at('conf/mail.yml'), at('conf/post.yml'));
  assert.deepEqual([facts()[0].status, facts()[0].detail], ['moved', 'the file is gone; the same words are in conf/post.yml']);
  assert.equal(JSON.parse(kb('find', 'fact', '--json').stdout)[0].label, 'CHANGED');
  write('conf/b.yml', 'workers: 14\n');
  assert.equal(facts()[0].status, 'gone');
});

test('check: an ordinary footnote is left alone and a malformed quote is reported', t => {
  const text = 'One.[^1] Two.[^2] Three.[^3] Four.[^4]\n\n[^1]: See https://example.com "the site"\n[^2]: Ask the platform team.\n[^3]: conf.yml "max_mb: 20\n[^4]: See the guide "quick start"\n[^5]: https://a.io/b.md "c"\n```\n[^6]: gone.yml "x: 1"\n```\n[^7]: conf.yml \'max_mb: 20\'\n';
  assert.deepEqual(base(t, { 'n.md': text, 'conf.yml': 'max_mb: 20' }).facts().map(f => [f.line, f.status]), [[5, 'unreadable'], [11, 'unreadable']]);
});

test('check: another folder is quoted by the name kb.json gives it, and only then', t => {
  const site = { 'kb/n.md': note('site:about.md', 'support ends in 2029'), 'web/about.md': 'Here support ends in 2029.\n' };
  const named = base(t, { ...site, 'kb/kb.json': '{"sources": {"site": "../web"}}' });
  assert.equal(named.facts('--root', 'kb')[0].status, 'backed');
  assert.match(base(t, site).facts('--root', 'kb')[0].detail, /no source is named "site" in kb\.json/);
  const broken = base(t, { ...site, 'kb/kb.json': '{' }).kb('check', '--root', 'kb');
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /kb\.json is not valid JSON/);
});

test('check: a path or a link that leaves its folder is refused and never quoted back', t => {
  const { root, facts } = base(t, { 'kb/n.md': note('../secret.txt', 'the key is 1'), 'kb/m.md': note('link.txt', 'the key is 1'), 'secret.txt': 'the key is 2\n' });
  symlinkSync(join(root, 'secret.txt'), join(root, 'kb/link.txt'));
  for (const f of facts('--root', 'kb')) assert.deepEqual([f.status, f.detail], ['gone', 'the path leads outside its source folder']);
});

test('check: one page or one folder can be checked alone, and a wrong path is an error, not a pass', t => {
  const { kb } = base(t, { 'notes/a.md': note('s', 'x y'), 'notes/b.md': note('s', 'gone words'), 'other/c.md': note('s', 'gone words'), s: 'x y' });
  assert.equal(kb('check', 'notes/a.md').status, 0);
  assert.match(kb('check', 'notes/').stdout, /2 quoted facts in 2 documents: 1 backed, 1 need attention/);
  assert.equal(kb('check', 'notes/zzz.md').status, 2);
});

test('find: labels say backed, changed or unchecked, and the best section is cited by line', t => {
  const { kb, write } = base(t, {
    'notes/trash.md': `# Trash\n\nIntro.\n\n## How long\n\nDeleted files stay 30 days.[^1]\n\n[^1]: conf.yml "trash_days: 30"\n`,
    'notes/misc.md': '# Misc\n\nDeleted rows are logged.\n', 'conf.yml': 'trash_days: 30\n',
  });
  const first = () => JSON.parse(kb('find', 'how long do deleted files stay', '--json').stdout);
  assert.deepEqual(first().map(r => [r.page, r.line, r.label]), [['notes/trash.md', 5, 'BACKED'], ['notes/misc.md', 1, 'UNCHECKED']]);
  assert.match(first()[1].why, /^last edited 0 days ago$/);
  write('conf.yml', 'trash_days: 21\n');
  assert.deepEqual([first()[0].label, first()[0].why], ['CHANGED', 'line 9, now reads: trash_days: 21']);
});

test('find: a title outranks a passing mention, endings and accents do not matter, and named folders are searched', t => {
  const { kb } = base(t, {
    'kb/a.md': '# Invoices\n\nSent monthly.\n', 'kb/b.md': `# Other\n\n${'Something else entirely. '.repeat(30)} An invoice is mentioned.\n`,
    'web/cafe.md': '# Cafés\n\nOpening hours.\n', 'kb/kb.json': '{"sources": {"site": "../web"}}',
  });
  const pages = (...words) => JSON.parse(kb('find', ...words, '--root', 'kb', '--json').stdout || '[]').map(r => r.page);
  assert.deepEqual(pages('invoice'), ['a.md', 'b.md']);
  assert.deepEqual(pages('cafe'), ['site:cafe.md']);
});

test('find: the age comes from git history, not from when the files were checked out', t => {
  const { root, kb } = base(t, { 'old.md': '# Backups\n\nNightly.\n' });
  const at = new Date(Date.now() - 400 * 86_400_000).toISOString();
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at } });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x');
  assert.match(kb('find', 'backups').stdout, /\[UNCHECKED: last edited 400 days ago\]/);
});

test('find: headings in front matter and code fences are not sections, and underlined ones are', t => {
  const { kb } = base(t, { 'a.md': '---\ntitle: Real title\n# not: one\n---\n\nIntro.\n\n```\n# zebra\n```\n\nSecond part\n-----------\n\nzebra crossing\n' });
  const [r] = JSON.parse(kb('find', 'second part', '--json').stdout);
  assert.deepEqual([r.title, r.section, r.line], ['Real title', 'Second part', 12]);
});

test('nothing found, no words, an unknown option and a missing folder are told apart', t => {
  const { kb } = base(t, { 'a.md': '# A\n\nText.\n' });
  assert.deepEqual([kb('find', 'zebra').status, kb('find').status, kb('check', '--fast').status, kb('check', '--root', 'nope').status, kb('tidy').status, kb('--help').status], [1, 2, 2, 2, 2, 0]);
  assert.match(kb('find', 'zebra').stderr, /may not cover this/);
});

test('nothing in the knowledge base is ever written', t => {
  const { root, kb } = base(t, { 'a.md': note('s.txt', 'x y'), 's.txt': 'x z' });
  const state = () => readdirSync(root, { recursive: true }).sort().map(f => [f, statSync(join(root, f)).mtimeMs, readFileSync(join(root, f), 'utf8')]);
  const before = state();
  kb('find', 'fact'); kb('check');
  assert.deepEqual(state(), before);
});

test('a long list of problems is cut short and says so', t => {
  const many = Array.from({ length: 60 }, (_, i) => `Fact ${i}.[^${i}]`).join('\n') + '\n\n' + Array.from({ length: 60 }, (_, i) => `[^${i}]: s.txt "never there ${i}"`).join('\n');
  const { kb } = base(t, { 'a.md': many, 's.txt': 'x' });
  assert.match(kb('check').stdout, /^… and 10 more; --json lists them all$/m);
});
