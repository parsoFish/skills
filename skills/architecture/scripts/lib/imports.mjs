// Which source file imports which, for JavaScript and TypeScript. Offline: a relative import is
// resolved to its file, an import of a package of the repository to that package, a tsconfig or
// jsconfig path alias to its file. What resolves to nothing is returned, never dropped.
import { readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, dirname, posix } from 'node:path';
import { walkFiles } from './walk.mjs';

export const CODE = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.jsx', '.vue', '.svelte', '.astro'];
const BEFORE = /[^\w$.](?:from|import|require\s*\(|import\s*\()\s*$/;
// `import type … from` and `export type … from`: erased at build, so no file depends on the other when it runs
const TYPE_ONLY = /(?:^|[^\w$.])(?:import|export)\s+type\s+(?!from\s*$)[^;'"]*from\s*$/;

/** Every module specifier a source text imports, re-exports or requires, in order: the string
 * literals that follow `from`, `import`, `require(` or `import(`. Comments, other strings and
 * type-only imports are skipped. */
export function specifiers(text) {
  const found = [];
  let code = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i], two = c + (text[i + 1] ?? '');
    if (two === '//') { while (i + 1 < text.length && text[i + 1] !== '\n') i++; }
    else if (two === '/*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 1; code += ' '; }
    else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1;
      if (BEFORE.test(code.length < 40 ? ` ${code}` : code.slice(-40)) && !TYPE_ONLY.test(code.slice(Math.max(0, code.lastIndexOf('""'))))) found.push(text.slice(i + 1, j));
      code += '""';
      i = j;
    } else code += c;
  }
  return found;
}

const isFile = path => { try { return statSync(path).isFile(); } catch { return false; } };
const read = path => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };

/** The file a path without its extension stands for, or null. */
function fileAt(root, base) {
  // `./x.js` written for a `./x.ts` source is the TypeScript convention
  const stem = base.replace(/\.[cm]?js$/, '');
  const candidates = [base, ...CODE.map(e => base + e), ...CODE.map(e => `${base}/index${e}`), ...(stem === base ? [] : ['.ts', '.tsx', '.mts', '.cts'].map(e => stem + e))];
  return candidates.find(c => !c.startsWith('..') && isFile(join(root, c))) ?? null;
}

/** [{ dir, prefix, suffix, targets }] from `paths` and `baseUrl` of every tsconfig and jsconfig, deepest directory first. */
function aliases(root) {
  const out = [];
  for (const file of walkFiles(root, ['.json']).filter(f => /(^|\/)[tj]sconfig[^/]*\.json$/.test(f))) {
    let options;
    // the config format allows comments and trailing commas
    try { options = JSON.parse(read(join(root, file)).replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, (m, s) => s ?? '').replace(/,(\s*[}\]])/g, '$1')).compilerOptions ?? {}; } catch { continue; }
    const dir = dirname(file) === '.' ? '' : `${dirname(file)}/`, base = posix.join(dir, options.baseUrl ?? '.');
    for (const [pattern, targets] of Object.entries({ ...(options.baseUrl ? { '*': ['*'] } : {}), ...options.paths })) {
      const [prefix, suffix] = pattern.split('*');
      out.push({ dir, prefix, suffix, targets: [targets].flat().map(t => posix.join(base, t)) });
    }
  }
  return out.sort((a, b) => b.dir.length - a.dir.length);
}

/** [{ file, imports: [file], unresolved: [specifier] }] for every source file under root, sorted.
 * `packages` is [{ name, dir }]: an import of one resolves to its package.json. `declared` holds
 * the package names some package.json declares; an import of one, or of a runtime built-in, is
 * neither an edge nor unresolved. */
export function extractImports(root, packages = [], declared = new Set()) {
  const known = aliases(root);
  const resolve = (file, spec) => {
    if (spec.startsWith('.')) return fileAt(root, posix.join(dirname(file), spec));
    const pkg = packages.find(p => spec === p.name || spec.startsWith(`${p.name}/`));
    if (pkg) return `${pkg.dir}/package.json`;
    for (const a of known) {
      if (!file.startsWith(a.dir) || !spec.startsWith(a.prefix) || (a.suffix === undefined ? spec !== a.prefix : !spec.endsWith(a.suffix))) continue;
      const hit = a.targets.map(t => fileAt(root, t.replace('*', spec.slice(a.prefix.length, spec.length - (a.suffix?.length ?? 0))))).find(Boolean);
      if (hit) return hit;
    }
    const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
    return declared.has(name) || spec.startsWith('node:') || builtinModules.includes(name) ? undefined : null;
  };
  return walkFiles(root, CODE).map(file => {
    const imports = new Set(), unresolved = [];
    for (const spec of specifiers(read(join(root, file)))) { const to = resolve(file, spec); if (to) imports.add(to); else if (to === null) unresolved.push(spec); }
    return { file, imports: [...imports].sort(), unresolved };
  });
}
