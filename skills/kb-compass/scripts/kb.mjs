#!/usr/bin/env node
// kb: search a knowledge base and check its quoted facts against their sources. Offline and read-only.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { changed, files, isDoc, read, sections, sources } from './lib/pages.mjs';
import { excerpt, rank } from './lib/search.mjs';
import { verify } from './lib/evidence.mjs';

const USAGE = `usage: node kb.mjs find <words...> [--root <folder>] [--limit <n>] [--json]
       node kb.mjs check [<page or folder>...] [--root <folder>] [--json]

find   the sections that best match the words, one per page, each with a label:
         BACKED     every fact it quotes evidence for still matches its source
         CHANGED    a quoted source no longer says what the page says
         UNCHECKED  it quotes no evidence; the label gives its age
check  every fact with quoted evidence: how many still hold, and each one that needs attention.

The knowledge base is every document under --root (default: the working directory). A fact is tied
to its source by a footnote, the path being relative to the root:
  Uploads stop at 20 MB.[^1]
  [^1]: config/upload.yml "max_size_mb: 20"
To search and quote folders outside the root, name them in kb.json at the root and write name:path
in the footnote: {"sources": {"site": "../website/content"}}

Nothing is written. exit 0 all well, 1 something needs attention or nothing was found, 2 bad arguments`;

const DAY = 86_400_000, SHOWN = 50;
const fail = message => { console.error(`kb: ${message}`); process.exit(2); };

function options(argv) {
  const out = { words: [], root: '.', limit: 8, json: false };
  for (let i = 0; i < argv.length; i++) {
    const value = () => (argv[i + 1] === undefined ? fail(`${argv[i]} needs a value`) : argv[++i]);
    if (argv[i] === '--json') out.json = true;
    else if (argv[i] === '--root') out.root = value();
    else if (argv[i] === '--limit') { out.limit = Number(value()); if (!(Number.isInteger(out.limit) && out.limit > 0)) fail('--limit must be a whole number above 0'); }
    else if (argv[i].startsWith('--')) fail(`unknown option ${argv[i]}\n${USAGE}`);
    else out.words.push(argv[i]);
  }
  if (!existsSync(out.root) || !statSync(out.root).isDirectory()) fail(`no such folder: ${out.root}`);
  return out;
}

const pagesOf = folder => files(folder).filter(isDoc);

function find({ words, root, limit, json }) {
  if (!words.join('').trim()) fail('find needs some words to look for');
  const from = sources(root), docs = [], seen = new Set(), rows = [];
  for (const [name, folder] of from) {
    for (const path of pagesOf(folder)) {
      const real = realpathSync(resolve(folder, path)), text = seen.has(real) ? null : read(folder, path);
      seen.add(real);
      if (text === null) continue;
      const page = sections(path, text);
      for (const s of page.sections) docs.push({ ...s, title: page.title, name, path, text });
    }
  }
  const age = new Map(), listed = new Set();
  for (const r of rank(docs, words.join(' '))) {
    const id = r.name ? `${r.name}:${r.path}` : r.path;
    if (listed.has(id)) continue;
    listed.add(id);
    const facts = r.name ? [] : verify(r.path, r.text, from), bad = facts.filter(f => !['backed', 'moved'].includes(f.status));
    if (!age.has(r.name)) age.set(r.name, changed(from.get(r.name)));
    const days = Math.max(0, Math.floor((Date.now() - age.get(r.name)(r.path)) / DAY));
    const label = bad.length ? 'CHANGED' : facts.length ? 'BACKED' : 'UNCHECKED';
    const why = bad.length ? bad.map(f => `line ${f.line}, ${f.detail}`).join('; ') : facts.length ? `${facts.length} quoted fact${facts.length === 1 ? ' still holds' : 's still hold'}` : `last edited ${days} days ago`;
    rows.push({ page: id, line: r.line, label, why, title: r.title, section: r.heading, excerpt: excerpt(r.body, words.join(' ')) });
    if (rows.length === limit) break;
  }
  if (json) console.log(JSON.stringify(rows, null, 1));
  else for (const r of rows) console.log(`${r.page}:${r.line}  [${r.label}: ${r.why}]\n  ${r.title}${r.section && r.section !== r.title ? ` > ${r.section}` : ''}\n  ${r.excerpt}\n`);
  if (!rows.length) console.error('kb: nothing matched; the knowledge base may not cover this');
  return rows.length ? 0 : 1;
}

function check({ words, root, json }) {
  const from = sources(root), all = pagesOf(from.get('')), wanted = words.map(w => w.replace(/\\/g, '/').replace(/^\.\/|\/$/g, ''));
  for (const w of wanted) if (w !== '.' && !all.some(p => p === w || p.startsWith(`${w}/`))) fail(`no document at ${w} under ${root}`);
  const pages = wanted.length && !wanted.includes('.') ? all.filter(p => wanted.some(w => p === w || p.startsWith(`${w}/`))) : all;
  const facts = pages.flatMap(p => verify(p, read(from.get(''), p) ?? '', from)), bad = facts.filter(f => f.status !== 'backed');
  if (json) console.log(JSON.stringify(facts, null, 1));
  else {
    for (const f of bad.slice(0, SHOWN)) console.log(`${f.status.toUpperCase()}  ${f.page}:${f.line}\n  says: ${f.claim}\n  evidence: ${f.evidence}\n  ${f.detail}`);
    if (bad.length > SHOWN) console.log(`… and ${bad.length - SHOWN} more; --json lists them all`);
    console.log(`${facts.length} quoted fact${facts.length === 1 ? '' : 's'} in ${pages.length} document${pages.length === 1 ? '' : 's'}: ${facts.length - bad.length} backed, ${bad.length} need attention`);
  }
  return bad.length ? 1 : 0;
}

const [command, ...rest] = process.argv.slice(2);
if (!command || command === '--help' || command === '-h' || rest.includes('--help')) { console.log(USAGE); process.exit(command ? 0 : 2); }
if (command !== 'find' && command !== 'check') fail(`unknown command ${command}\n${USAGE}`);
try { process.exitCode = command === 'find' ? find(options(rest)) : check(options(rest)); } catch (e) { fail(e.message); }
