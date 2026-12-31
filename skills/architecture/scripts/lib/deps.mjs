// The dependency ledger: every package a package.json of the repository declares, and the source
// files that import it. Read-only.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { walkFiles, isTestPath } from './walk.mjs';
import { CODE, specifiers } from './imports.mjs';

const json = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new Error(`${path}: ${e.message}`); } };
const manifests = root => walkFiles(root, ['package.json']).filter(f => /(^|\/)package\.json$/.test(f) && !isTestPath(f))
  .map(file => { const dir = dirname(file) === '.' ? '' : dirname(file); return { dir, file, ...json(join(root, file)) }; });

/** [{ name, dir }] of every package below the root, sorted by directory: any directory with a
 * package.json, whatever declares the workspace. A package without a name is named by its directory. */
export const packagesOf = root => manifests(root).filter(m => m.dir).map(m => ({ name: m.name ?? m.dir, dir: m.dir })).sort((a, b) => a.dir.localeCompare(b.dir));

/** Every package name some package.json declares, in any dependency field. */
export const declaredNames = root => new Set(manifests(root).flatMap(m => ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap(k => Object.keys(m[k] ?? {}))));

/** [{ name, version, declaredBy: [package], importedBy: [file] }] sorted by name, or null when the
 * repository has no package.json. Read from `dependencies`; a package of the repository is not a
 * row. `importedBy` holds the non-test source files that import it, then each package.json whose
 * scripts name it. */
export function extractDeps(root) {
  const all = manifests(root);
  if (!all.length) return null;
  const own = new Set(all.map(m => m.name)), declared = new Map();
  for (const m of all) for (const [name, version] of Object.entries(m.dependencies ?? {})) {
    if (!own.has(name)) (declared.get(name) ?? declared.set(name, []).get(name)).push({ by: m.name ?? (m.dir || 'package.json'), version });
  }
  const sources = walkFiles(root, CODE).filter(f => !isTestPath(f)).map(file => { try { return [file, specifiers(readFileSync(join(root, file), 'utf8'))]; } catch { return [file, []]; } });
  return [...declared].sort(([a], [b]) => a.localeCompare(b)).map(([name, declarers]) => {
    declarers.sort((a, b) => a.by.localeCompare(b.by));
    // `react` is imported as `react` or `react/…`, never as `react-dom`
    const word = new RegExp(`(^|[^\\w@/.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w.-])`);
    const importedBy = [...sources.filter(([, specs]) => specs.some(s => s === name || s.startsWith(`${name}/`))).map(([file]) => file),
      ...all.filter(m => Object.values(m.scripts ?? {}).some(s => word.test(s))).map(m => `${m.file} scripts`)];
    return { name, version: [...new Set(declarers.map(d => d.version))].join(', '), declaredBy: declarers.map(d => d.by), importedBy };
  });
}
