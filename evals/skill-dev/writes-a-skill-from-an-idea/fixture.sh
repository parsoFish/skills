#!/usr/bin/env bash
# A stranger's service repository with a house procedure for database migrations that nothing
# documents: numbered SQL files, a paired down file, a manifest, and a check script. No skills yet.
set -e
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
mkdir -p db/migrations tools src
cat > package.json << 'JSON'
{
  "name": "parcel-api",
  "version": "2.3.0",
  "private": true,
  "type": "module",
  "scripts": {
    "check:migrations": "node tools/check-migrations.mjs",
    "test": "node --test"
  }
}
JSON
cat > AGENTS.md << 'MD'
# parcel-api

Node service that tracks parcels. Run `npm test` before you finish. Keep changes small.
MD
cat > db/migrations/0001_create_parcels.sql << 'SQL'
CREATE TABLE parcels (id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, created_at TEXT NOT NULL);
SQL
cat > db/migrations/0001_create_parcels.down.sql << 'SQL'
DROP TABLE parcels;
SQL
cat > db/migrations/0002_add_tracking_code.sql << 'SQL'
ALTER TABLE parcels ADD COLUMN tracking_code TEXT;
CREATE UNIQUE INDEX parcels_tracking_code ON parcels (tracking_code);
SQL
cat > db/migrations/0002_add_tracking_code.down.sql << 'SQL'
DROP INDEX parcels_tracking_code;
ALTER TABLE parcels DROP COLUMN tracking_code;
SQL
cat > db/migrations/manifest.txt << 'TXT'
0001_create_parcels
0002_add_tracking_code
TXT
cat > tools/check-migrations.mjs << 'JS'
// Fails when a migration has no down file, a number is reused or skipped, or the manifest and
// the folder disagree.
import { readdirSync, readFileSync } from 'node:fs';
const dir = new URL('../db/migrations/', import.meta.url);
const files = readdirSync(dir);
const ups = files.filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f) && !f.endsWith('.down.sql')).map(f => f.slice(0, -4)).sort();
const manifest = readFileSync(new URL('manifest.txt', dir), 'utf8').split('\n').filter(Boolean);
const problems = [];
ups.forEach((name, i) => {
  if (!files.includes(`${name}.down.sql`)) problems.push(`${name}: no down file`);
  if (Number(name.slice(0, 4)) !== i + 1) problems.push(`${name}: expected number ${String(i + 1).padStart(4, '0')}`);
});
if (manifest.join() !== ups.join()) problems.push('manifest.txt does not list the migrations in order');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`${ups.length} migrations ok`);
JS
cat > src/db.mjs << 'JS'
export const tables = ['parcels'];
JS
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
