// A throwaway project on disk for the architecture kit's tests; removed when the test ends.
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

export const SCRIPTS = fileURLToPath(new URL('../../skills/architecture/scripts/', import.meta.url));

export function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'arch-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [p, c] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), c); }
  return root;
}
