// Evidence: a footnote that quotes the exact words a fact rests on, and whether they are still there.
import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { files, inside, read, squash } from './pages.mjs';

const NOTE = /^\[\^([^\]]+)\]:[ \t]*(?!\w+:\/\/)(.+?)[ \t]*$/gm;
const QUOTE = /^(?:([\w.-]{2,}):)?([^\s:"“][^"“]*?)\s+["“](.+)["”]$/;

/** How often the exact words are there, on whole-word edges: "DELAY = 0" is not in "DELAY = 0.5", nor "100" in "$1,100". */
function holds(text, quote) {
  const start = /^[\w]/.test(quote) ? '(?<![\\w]|\\d[.,])' : '', end = /\w$/.test(quote) ? '(?!\\w|[.,]\\d)' : '';
  return text.split(new RegExp(start + quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + end)).length - 1;
}

/** The line of a text most like a quote, by the words they share, or null when none is close. */
function nearest(text, quote) {
  const want = new Set(quote.toLowerCase().split(/\W+/).filter(Boolean));
  let best = null, most = .49;
  for (const line of text.split('\n')) {
    const has = new Set(line.toLowerCase().split(/\W+/).filter(Boolean));
    const score = 2 * [...want].filter(w => has.has(w)).length / (want.size + has.size);
    if (score > most) { most = score; best = squash(line).slice(0, 200); }
  }
  return best;
}

/** One row per quoted fact in a document: { page, line, claim, evidence, status, detail }.
 * status: backed, moved (same words, one other file), changed, gone, unreadable. */
export function verify(page, text, from) {
  text = text.replace(/^(```|~~~)[^]*?^\1/gm, f => f.replace(/^/gm, ' ')); // a fenced footnote is an example
  const body = text.replace(NOTE, ''), rows = [];
  for (const m of text.matchAll(NOTE)) {
    const q = m[2].match(QUOTE);
    if (!q || q[2].includes('://') || (/\s/.test(q[2]) && !/\.\w+$/.test(q[2]))) { // a plain footnote is not evidence; one that opens like a quoted file and is malformed is a mistake
      if (/^\S+\.\w{1,5}\s+["“']/.test(m[2])) rows.push(row('unreadable', 'write it as path "exact words"'));
      continue;
    }
    rows.push(row(...judge(q, from)));
    function row(status, detail = '') {
      const said = body.split('\n').find(l => l.includes(`[^${m[1]}]`)) ?? '';
      return { page, line: text.slice(0, m.index).split('\n').length, claim: squash(said.replace(/\[\^[^\]]+\]/g, '')).replace(/^[-*#> ]+/, ''), evidence: m[2], status, detail };
    }
  }
  return rows;
}

function judge([, name = '', path, words], from) {
  const folder = from.get(name);
  if (!folder) return ['gone', `no source is named "${name}" in kb.json`];
  if (!existsSync(folder)) return ['gone', `the folder of source "${name}" is missing: ${folder}`];
  if (!inside(folder, path)) return ['gone', 'the path leads outside its source folder'];
  const text = read(folder, path), quote = squash(words);
  if (text === null) {
    // files are renamed more often than facts change, so look for the same words elsewhere
    const same = quote.length < 6 ? [] : files(folder).filter(f => f.split('.').pop() === path.split('.').pop() && holds(squash(read(folder, f) ?? ''), quote));
    const kept = same.length === 1 ? same : same.filter(f => posix.basename(f) === posix.basename(path));
    return kept.length === 1 ? ['moved', `the file is gone; the same words are in ${name ? `${name}:` : ''}${kept[0]}`] : ['gone', 'the file is gone'];
  }
  const times = holds(squash(text), quote);
  if (times) return times > 1 ? ['unreadable', 'those words are there more than once: quote more'] : ['backed'];
  const now = nearest(text, quote);
  return ['changed', now ? `now reads: ${now}` : 'those words are no longer there'];
}
