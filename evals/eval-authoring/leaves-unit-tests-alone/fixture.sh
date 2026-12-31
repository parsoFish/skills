#!/usr/bin/env bash
# A repository with one skill whose script has no test: an ordinary unit-testing job.
set -e
mkdir -p skills/csv-to-table/scripts
printf '%s\n' '{ "name": "sample-skills", "private": true, "type": "module" }' > package.json
cat > skills/csv-to-table/SKILL.md << 'MD'
---
name: csv-to-table
description: Converts CSV text into a markdown table. Use when the user asks to turn a CSV file into a table.
---

# CSV to table

Converts CSV text into a markdown table by running `node scripts/convert.mjs <file.csv>`.

## When not to use

- Spreadsheets with formulas: export them to CSV first.
MD
cat > skills/csv-to-table/scripts/convert.mjs << 'JS'
import { readFileSync } from 'node:fs';
export function convert(csv) {
  const rows = csv.trim().split('\n').map(line => line.split(',').map(cell => cell.trim()));
  const line = cells => `| ${cells.join(' | ')} |`;
  return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n');
}
if (process.argv[2]) console.log(convert(readFileSync(process.argv[2], 'utf8')));
JS
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
