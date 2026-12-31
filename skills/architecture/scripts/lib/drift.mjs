// Compare the declared model with the import graph the code shows. Pure.

const ARROW = /\s*(-\.->|-->)(?:\|[^|]*\|)?\s*/;
const NODE = /^([^\s[\](){}|;&"]+?)(?:[[({]+(?:"([^"]*)"|[^"]*?)[\])}]+)?$/;

/** { edges: [{from, to, runtime}], unread: [line] } from a model file's mermaid block, or null
 * when it has none. `a --> b` is an import the code must show; `a -.-> b` is any other
 * relationship and is never checked. A node's name is its id, or the quoted label of an id like
 * `n0`. A line that is neither a node nor such an edge is returned in `unread`. */
export function declaredEdges(text) {
  const block = text.match(/```mermaid\r?\n([\s\S]*?)```/);
  if (!block) return null;
  const edges = [], unread = [], labels = new Map();
  for (const raw of block[1].split(/\r?\n/)) {
    const line = raw.replace(/%%.*$/, '').trim().replace(/;$/, '');
    if (!line || /^(flowchart|graph)\b/.test(line)) continue;
    const parts = line.split(ARROW), nodes = parts.filter((_, i) => i % 2 === 0).map(p => p.match(NODE));
    if (nodes.includes(null)) { unread.push(raw.trim()); continue; }
    const names = nodes.map(([, id, label]) => { if (label !== undefined && /^n\d+$/.test(id)) labels.set(id, label); return labels.get(id) ?? id; });
    for (let i = 1; i < names.length; i++) edges.push({ from: names[i - 1], to: names[i], runtime: parts[2 * i - 1] !== '-->' });
  }
  return { edges, unread };
}

/** undeclared: imports the model does not declare. absent: declared imports the code does not have. */
export function drift(declared, graph) {
  const key = e => `${e.from} ${e.to}`;
  const solid = declared.filter(e => !e.runtime);
  const claimed = new Set(solid.map(key)), shown = new Set(graph.edges.map(key));
  const undeclared = graph.edges.filter(e => !claimed.has(key(e)));
  const absent = solid.filter(e => !shown.has(key(e))).map(({ from, to }) => ({ from, to }));
  return { undeclared, absent, unexplained: undeclared.length + absent.length };
}
