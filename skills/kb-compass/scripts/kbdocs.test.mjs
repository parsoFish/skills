import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Run a Python snippet against the module and return the JSON it prints. */
function py(code) {
  const r = spawnSync('python3', ['-B', '-c', `import sys, json; sys.path.insert(0, ${JSON.stringify(HERE)})\n${code}`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const ANALYSE = `
import kbdocs as K
t = {"docs/a.md": '# Setup { #setup }\\n[gone](gone.md) [ok](b.md) [site](/x/y) \`[code](no.md)\`\\nUses src/app.py\\n\`\`\`\\n[fenced](nope.md)\\n\`\`\`', "docs/b.md": "# B\\n[[a]] [web](https://x.org/q.md)"}
r = K.analyse(t, list(t) + ["src/app.py"])
print(json.dumps({p: {**v, "names": sorted(v["names"])} for p, v in r.items()}))`;

test('analyse resolves links, ignores code, and names the files a doc mentions', () => {
  const r = py(ANALYSE);
  assert.deepEqual(r['docs/a.md'].broken, ['gone.md']);
  assert.equal(r['docs/a.md'].title, 'Setup');
  assert.deepEqual(r['docs/a.md'].names, ['src/app.py']);
  assert.equal(r['docs/a.md'].refs, 1);
  assert.equal(r['docs/b.md'].refs, 1);
});

test('drift counts only changes made after the document', () => {
  assert.deepEqual(py('import kbdocs as K\nprint(json.dumps(K.drift(["a", "b"], {"a": [1, 5, 9], "b": [2]}, 4)))'), [1, 2]);
});
