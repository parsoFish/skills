// Sorted, slash-separated file paths under a root, relative to it. Read-only.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', 'target', 'vendor', '__pycache__', 'venv']);

export const isTestPath = path => /(^|\/)(tests?|__tests__|test-fixtures|fixtures|stories)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/.test(path);

/** Every file under root whose name ends in one of `exts` (all files when omitted). Hidden
 * directories and the dependency and build directories in SKIP are not entered. */
export function walkFiles(root, exts) {
  const out = [];
  const walk = (dir, rel) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!e.name.startsWith('.') && !SKIP.has(e.name)) walk(join(dir, e.name), path); }
      else if (e.isFile() && (!exts || exts.some(x => e.name.endsWith(x)))) out.push(path);
    }
  };
  walk(root, '');
  return out.sort();
}
