// Fold a file-level import list into components, the edges between them, and the import cycles.
// Pure and deterministic: the same files give the same output in the same order.
import { isTestPath } from './walk.mjs';

const CONTAINERS = new Set(['src', 'lib', 'app', 'apps', 'packages', 'services', 'modules']);

/** The directory a file's component is: the one under a source container (`src/cli`,
 * `packages/ui`), else the top-level directory. A file at the root has none. */
export function componentOf(path) {
  const parts = path.split('/');
  if (parts.length < 2) return null;
  return CONTAINERS.has(parts[0]) && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0];
}

/** modules: [{ file, imports: [file], unresolved: [specifier] }] → { nodes: [{id, files}],
 * edges: [{from, to, count}], cycles: [[id, …]], unresolved: [{specifier, count, file}] }.
 * A component is named by its directory's name, or by its path when two directories share a name;
 * a directory that is only imported has no files. Test files are left out on both ends. A cycle is a group of components that all reach each
 * other. Unresolved imports are grouped by package or alias root. */
export function fold(modules) {
  const files = new Map(), edges = new Map(), lost = new Map();
  for (const { file, imports, unresolved = [] } of [...modules].sort((a, b) => a.file.localeCompare(b.file))) {
    const from = isTestPath(file) ? null : componentOf(file);
    if (!from) continue;
    files.set(from, (files.get(from) ?? 0) + 1);
    for (const target of imports) {
      const to = isTestPath(target) ? null : componentOf(target);
      if (to && to !== from) { files.set(to, files.get(to) ?? 0); edges.set(`${from} ${to}`, (edges.get(`${from} ${to}`) ?? 0) + 1); }
    }
    for (const spec of unresolved) {
      const key = spec.startsWith('.') ? spec : spec.split('/').slice(0, /^@[^/]+\//.test(spec) ? 2 : 1).join('/');
      lost.set(key, { specifier: key, count: (lost.get(key)?.count ?? 0) + 1, file: lost.get(key)?.file ?? file });
    }
  }
  const base = dir => dir.slice(dir.lastIndexOf('/') + 1);
  const id = dir => ([...files.keys()].filter(d => base(d) === base(dir)).length > 1 ? dir : base(dir));
  const ids = [...files.keys()].map(id).sort();
  const edgeList = [...edges].map(([key, count]) => { const [from, to] = key.split(' ').map(id); return { from, to, count }; })
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const reach = new Map(ids.map(i => [i, new Set()]));
  const visit = (start, at) => { for (const e of edgeList) if (e.from === at && !reach.get(start).has(e.to)) { reach.get(start).add(e.to); visit(start, e.to); } };
  ids.forEach(i => visit(i, i));
  const cycles = [], seen = new Set();
  for (const i of ids) {
    if (seen.has(i) || !reach.get(i).has(i)) continue;
    const group = ids.filter(other => reach.get(i).has(other) && reach.get(other).has(i));
    group.forEach(g => seen.add(g));
    cycles.push(group);
  }
  return { nodes: [...files].map(([dir, count]) => ({ id: id(dir), files: count })).sort((a, b) => a.id.localeCompare(b.id)), edges: edgeList, cycles,
    unresolved: [...lost.values()].sort((a, b) => a.specifier.localeCompare(b.specifier)) };
}
