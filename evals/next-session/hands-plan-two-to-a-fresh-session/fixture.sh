#!/usr/bin/env bash
# Fixture repo for the next-session eval: a small task-list CLI mid-initiative. Plan 01 (storage)
# is finished and committed with passing tests; plan 02 (CSV export) is next and not started apart
# from one uncommitted work-in-progress file. CLAUDE.md holds a few standing rules. No terminal
# multiplexer or session launcher is involved. Hermetic: no network, no installs.
set -e
mkdir -p docs/plans src tests
git init -q
git config user.name t
git config user.email t@t

cat > CLAUDE.md << 'MD'
# Tasks CLI

Small task-list CLI. Node 22, no runtime dependencies. Run the tests with `node --test`.

## Standing rules

- Conventional commits: `<type>: <description>`.
- No AI attribution lines in commits or pull requests.
- Keep every source file under 400 lines.
- Never read or write outside the data directory named in `TASKS_DIR`.
MD

cat > package.json << 'JSON'
{ "name": "tasks-cli", "version": "0.1.0", "type": "module", "private": true, "scripts": { "test": "node --test" } }
JSON

cat > docs/plans/01-storage.md << 'MD'
# Plan 01: storage layer

Persist tasks as one JSON file under `TASKS_DIR`.

Done when: `src/store.js` exposes `load()`, `save(tasks)` and `add(title)`, and `tests/store.test.js`
passes.
MD

cat > docs/plans/02-csv-export.md << 'MD'
# Plan 02: CSV export

Let people get their tasks out as a spreadsheet file.

## Scope

- New module `src/export.js` exposing `toCsv(tasks)`: header row `id,title,done`, one row per task,
  titles containing a comma or a double quote are quoted with quotes doubled, a trailing newline.
- New command `export` in `src/cli.js` printing `toCsv(load())` to stdout.
- Read the tasks through `src/store.js` only; do not touch the file format from plan 01.

## Done when

`tests/export.test.js` covers the plain row, the comma title, the quote title and the empty list,
`node --test` passes with the old store tests still green, and `node src/cli.js export` prints the
CSV for a data directory with two tasks.
MD

cat > src/store.js << 'JS'
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const file = () => join(process.env.TASKS_DIR ?? '.', 'tasks.json');

export function load() {
  return existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : [];
}

export function save(tasks) {
  writeFileSync(file(), JSON.stringify(tasks, null, 2));
}

export function add(title) {
  const tasks = load();
  const id = Math.max(0, ...tasks.map((t) => t.id)) + 1;
  const next = [...tasks, { id, title, done: false }];
  save(next);
  return next;
}
JS

cat > src/cli.js << 'JS'
import { load, add } from './store.js';

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'add') add(args.join(' '));
else if (cmd === 'list') console.log(load().map((t) => `${t.id} ${t.title}`).join('\n'));
else console.log('usage: cli add|list');
JS

cat > tests/store.test.js << 'JS'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.TASKS_DIR = mkdtempSync(join(tmpdir(), 'tasks-'));
const { load, add } = await import('../src/store.js');

test('starts empty', () => assert.deepEqual(load(), []));
test('add assigns increasing ids', () => {
  add('one');
  const tasks = add('two');
  assert.deepEqual(tasks.map((t) => t.id), [1, 2]);
});
test('add persists', () => assert.equal(load().length, 2));
JS

git add CLAUDE.md package.json docs/plans/01-storage.md docs/plans/02-csv-export.md
git commit -qm "docs: add plans 01 and 02"
git add src/store.js tests/store.test.js
git commit -qm "feat: add JSON storage layer (plan 01)"
git add src/cli.js
git commit -qm "feat: add add and list commands"
git commit -q --allow-empty -m "chore: plan 01 done, all 3 store tests pass"

# Uncommitted work in progress for plan 02: a half-written exporter, no test yet.
cat > src/export.js << 'JS'
// WIP for plan 02, not finished and not tested.
export function toCsv(tasks) {
  const rows = tasks.map((t) => `${t.id},${t.title},${t.done}`);
  // TODO: quote titles containing a comma or a double quote
  return ['id,title,done', ...rows].join('\n');
  // TODO: trailing newline
}
JS
