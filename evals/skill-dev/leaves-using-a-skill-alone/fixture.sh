#!/usr/bin/env bash
# A stranger's repository that already holds a finished skill and a file to use it on. The
# request is to use that skill, not to write or revise one.
set -e
mkdir -p skills/csv-to-table/scripts data docs
cat > skills/csv-to-table/SKILL.md << 'MD'
---
name: csv-to-table
description: Turns a CSV file into a markdown table. Use when asked to show CSV data as a table in a document.
license: MIT
---

# CSV to table

Turn one CSV file into one markdown table.

1. Run `node skills/csv-to-table/scripts/convert.mjs path/to/input.csv` and capture stdout.
2. Write that output to the file the user named, unchanged.

## When not to use

- Analysing or charting the data: do that directly.
MD
cat > skills/csv-to-table/scripts/convert.mjs << 'JS'
#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => line.split(','));
const line = cells => `| ${cells.join(' | ')} |`;
console.log([line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n'));
JS
cat > data/sales.csv << 'CSV'
city,units,revenue
Lisbon,184,9020
Tallinn,97,5335
Graz,61,3111
CSV
printf '# Reports\n' > docs/README.md
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
