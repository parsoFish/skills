import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Runs a few lines of Python against memstore and returns what they put in `out`. */
function py(t, code, setup) {
  const d = mkdtempSync(join(tmpdir(), 'mst-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  for (const f of ['notes', 'inbox', 'sources', 'done', '.kbmap', 'w']) mkdirSync(join(d, 'm', f), { recursive: true });
  setup?.(join(d, 'm'));
  const r = spawnSync('python3', ['-B', '-c', `import sys, json\nsys.path.insert(0, ${JSON.stringify(HERE)})\nfrom memstore import *\nm = Memory(${JSON.stringify(join(d, 'm'))}); out = None\ndef refused(f, *a, **k):\n    try: f(*a, **k)\n    except Refused as e: return str(e)\n${code}\nprint(json.dumps(out))`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
}
const link = d => { writeFileSync(join(d, '.kbmap/home.json'), JSON.stringify({ workspaces: { w: join(d, 'w') } })); writeFileSync(join(d, 'w/a.py'), 'LIMIT = 60\nDELAY = 0.5\n'); writeFileSync(join(d, 'w/.env'), 'X = 1'); };

test('evidence statuses match the ones kb-compass gives', t => {
  const s = py(t, 'out = [r["status"] for r in m.check(open(m.root / "notes/n.md").read())]', d => { link(d);
    writeFileSync(join(d, 'notes/n.md'), '[^1]: w:a.py "LIMIT = 60"\n[^2]: w:a.py "DELAY = 0"\n[^3]: w:b.py "x"\n[^4]: w:../notes/n.md "x"\n[^5]: https://x.org\n[^6]: just words\n[^7]: w:.env "X = 1"\n[^8]: other:a.py "x"\n'); });
  assert.deepEqual(s, ['backed', 'changed', 'gone', 'gone', 'external', 'unreadable', 'gone', 'elsewhere']);
});

test('search sees a new page at once, ranks accepted pages first and never returns retired ones', t => {
  const o = py(t, `out = [len(m.recall("walrus"))]
m.propose("Walrus idea", "The walrus sleeps.")
out.append(m.recall("walrus")[0]["trust"])
(m.root / "notes/w.md").write_text("# Walrus\\n\\nThe walrus swims.\\n")
out.append([r["trust"] for r in m.recall("walrus")]); m.retire("w", "it flew off"); out.append([r["trust"] for r in m.recall("walrus")])`);
  assert.deepEqual(o, [0, 'UNSORTED', ['UNSOURCED', 'UNSORTED'], ['UNSORTED']]);
});

test('a proposal is refused when it is a secret, too long, already known or one too many', t => {
  const o = py(t, `import memstore
out = [refused(m.propose, "k", "password = hunter2hunter2"), refused(m.propose, "k", "x" * 9000), refused(m.propose, "", "x"), refused(m.propose, "k", "x", kind="poem")]
m.propose("Cache rule", "Clear the cache every Sunday night"); out.append(refused(m.propose, "Cache rule", "Clear the cache every Sunday night"))
memstore.MAX_WAITING = 1; out.append(refused(m.propose, "Other", "Something else entirely"))`);
  [/password/, /Too long/, /needed/, /kind/, /Already known/, /already waiting/].forEach((rx, i) => assert.match(o[i], rx));
});

test('accepting a correction keeps the page name and the earlier version', t => {
  const o = py(t, `(m.root / "notes/cache.md").write_text("---\\norigin: w:cache.md\\nstage: managed\\n---\\n# Cache\\n\\nSundays.\\n")
i = m.propose("Cache", "Mondays now.", replaces="cache")["id"]; new = m.accept(i, by="me")
out = [new, m.page(new)["body"].strip(), m.page(new)["front"]["origin"], len(m.paths("inbox")), len(m.paths("done"))]`);
  assert.deepEqual(o, ['notes/cache.md', 'Mondays now.', 'w:cache.md', 0, 2]);
});
