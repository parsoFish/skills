// Reads the knowledge base: which files are in it, the sections of each document, and when each changed.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const DOC = new Set(['.md', '.mdx', '.markdown', '.rst', '.adoc', '.txt']);
const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'venv', '__pycache__', 'site-packages']);
const MAX_BYTES = 2_000_000;

export const isDoc = path => DOC.has(extname(path).toLowerCase());
export const squash = text => text.split(/\s+/).filter(Boolean).join(' ');

/** The named folders facts may be tied to. '' is the root; kb.json adds the rest. */
export function sources(root) {
  const file = join(root, 'kb.json'), out = new Map([['', resolve(root)]]);
  if (!existsSync(file)) return out;
  let named;
  try { named = JSON.parse(readFileSync(file, 'utf8')).sources ?? {}; } catch (e) { throw new Error(`kb.json is not valid JSON: ${e.message}`); }
  for (const [name, folder] of Object.entries(named)) {
    if (!/^[\w.-]{2,}$/.test(name)) throw new Error(`kb.json: a source name is two or more letters, digits, dots or dashes, not "${name}"`);
    if (typeof folder !== 'string') throw new Error(`kb.json: source "${name}" must be a folder path`);
    out.set(name, resolve(root, folder));
  }
  return out;
}

/** Every readable file under a folder, as paths with forward slashes. Hidden folders, installed
 * packages and links are left out. */
export function files(folder) {
  const out = [];
  const walk = dir => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const at = join(dir, e.name);
      if (e.isDirectory()) walk(at);
      else if (e.isFile()) out.push(relative(folder, at).split(sep).join('/'));
    }
  };
  if (existsSync(folder)) walk(folder);
  return out.sort();
}

/** A file's text, or null when it is missing, binary or too big to be a source of facts. */
export function read(folder, path) {
  const at = resolve(folder, path);
  if (!existsSync(at) || !statSync(at).isFile() || statSync(at).size > MAX_BYTES) return null;
  const text = readFileSync(at, 'utf8');
  return text.includes('\0') ? null : text;
}

/** True when a path stays inside its folder, links followed. */
export function inside(folder, path) {
  const at = resolve(folder, path), real = existsSync(at) ? realpathSync(at) : at;
  const from = relative(existsSync(folder) ? realpathSync(folder) : folder, real);
  return !isAbsolute(from) && from.split(sep)[0] !== '..';
}

/** When each file last changed, in ms: from Git where there is history, else from the file system. */
export function changed(folder) {
  const at = new Map();
  const git = spawnSync('git', ['-C', folder, '-c', 'core.quotePath=false', 'log', '--format=%x01%ct', '--name-only', '--relative', '--no-renames'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  let when = 0;
  if (git.status === 0) for (const line of git.stdout.split('\n')) {
    if (line.startsWith('\x01')) when = Number(line.slice(1)) * 1000;
    else if (line && !at.has(line)) at.set(line, when);
  }
  return path => at.get(path) ?? statSync(join(folder, path)).mtimeMs;
}

const clean = heading => heading.replace(/\s*\{\s*#[^}]*\}|[`*]/g, '').replace(/^[ #]+|[ #]+$/g, '');

/** A document's title and its sections: { heading, line, body }, line being where the section starts. */
export function sections(path, text) {
  const front = text.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/)?.[0] ?? '';
  const lines = text.split(/\r?\n/), skip = front ? front.split('\n').length - 1 : 0, out = [];
  let heading = '', line = skip + 1, body = [], fenced = false, first = '';
  const close = () => { if (heading || body.some(l => l.trim())) out.push({ heading, line, body: body.join('\n').trim() }); };
  for (let i = skip; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fenced = !fenced;
    const hash = fenced ? null : lines[i].match(/^#{1,6}\s+(.+)/);
    const ruled = !fenced && lines[i].trim() && !/^[|-]/.test(lines[i]) && /^([=\-~^"'*+])\1{2,}\s*$/.test(lines[i + 1] ?? '') && lines[i + 1].trim().length >= lines[i].trim().length - 1;
    if (!hash && !ruled) { body.push(lines[i]); continue; }
    close();
    heading = clean(hash ? hash[1] : lines[i]); first ||= heading; line = i + 1; body = [];
    if (ruled) i++;
  }
  close();
  const named = front.match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1], stem = basename(path, extname(path));
  return { title: clean(named ?? (first || (/^(_?index|readme)$/i.test(stem) ? basename(dirname(path)) : stem))), sections: out };
}
