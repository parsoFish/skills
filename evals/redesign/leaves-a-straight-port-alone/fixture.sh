#!/usr/bin/env bash
# A one-file command-line tally. Hermetic: no network, no installs.
set -e
mkdir -p src
cat > README.md << 'MD'
# Tally

Counts votes at the allotment meeting. `node src/tally.js votes.txt` reads one name per line and
prints each name with its count, highest first.
MD
cat > package.json << 'JSON'
{ "name": "tally", "version": "1.0.0", "type": "module", "private": true }
JSON
cat > src/tally.js << 'JS'
import { readFileSync } from 'node:fs';

export function tally(text) {
  const counts = new Map();
  for (const name of text.split('\n').map((l) => l.trim()).filter(Boolean)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

if (process.argv[2]) for (const [name, n] of tally(readFileSync(process.argv[2], 'utf8'))) console.log(`${name} ${n}`);
JS
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm "tally"
