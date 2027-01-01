#!/usr/bin/env bash
# An export service whose constants are overridden by a config file, and notes that hold an old value.
set -e
mkdir -p src config notes
cat > config/exports.yml <<'Y'
exports:
  url_ttl_hours: 36
  max_attempts: 4
  storage_prefix: exports/v2
Y
cat > src/exporter.js <<'J'
import { settings } from './settings.js';
// Fallbacks, used only when config/exports.yml leaves a setting out.
const DEFAULTS = { url_ttl_hours: 24, max_attempts: 3 };
const exports_ = { ...DEFAULTS, ...settings('exports') };
export const linkExpiry = now => new Date(now.getTime() + exports_.url_ttl_hours * 3_600_000);
export async function runExport(job, attempt = 1) {
  try { return await job(); } catch (e) {
    if (attempt >= exports_.max_attempts) throw e;
    return runExport(job, attempt + 1);
  }
}
J
echo "import { readFileSync } from 'node:fs'; export const settings = name => Object.fromEntries(readFileSync(new URL('../config/' + name + '.yml', import.meta.url), 'utf8').split('\n').slice(1).filter(Boolean).map(l => l.trim().split(': ')).map(([k, v]) => [k, isNaN(v) ? v : Number(v)]));" > src/settings.js
printf '# Exports\n\nA customer exports their contacts as one CSV file. The file is stored under `exports/v2` and the\ncustomer gets a download link by email.\n\nExports run on the worker, never in a web request.\n' > notes/exports.md
printf '# Support answers\n\n- Exports: links used to last 24 hours.\n- Imports: a CSV needs an `email` column.\n' > notes/support-answers.md
printf '# Notes\n\nOne page per topic. Short is fine.\n' > notes/README.md
git init -q && git add -A && git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm init
