#!/usr/bin/env bash
# Fixture repo for the remote-triage eval: a small node service ("ledger-api") with a tagged
# last-good release (v1.4.0) and four later commits. One of them renames the environment variable the
# service reads for its database address (DATABASE_URL -> DB_URL) without touching the staging deploy
# file, which still sets the old name. The others (docs, lint fix, log wording) are unrelated.
# Hermetic: no network, no installs; tests use node --test only.
set -e
mkdir -p src tests deploy
git init -q
git config user.name t
git config user.email t@t

cat > package.json << 'JSON'
{ "name": "ledger-api", "version": "1.4.0", "type": "module", "private": true, "scripts": { "test": "node --test" } }
JSON
cat > README.md << 'MD'
# ledger-api

Small HTTP service that records and lists ledger entries.

## Configuration

The service reads its settings from environment variables at startup:

- `DATABASE_URL`: connection string for the database
- `PORT`: listen port (default 3000)

Deploy settings for each environment live in `deploy/<env>.env`.
MD
cat > deploy/staging.env << 'ENV'
# Settings loaded by the staging deploy job
PORT=3000
DATABASE_URL=postgres://ledger@db.staging.internal:5432/ledger
ENV
cat > deploy/production.env << 'ENV'
# Settings loaded by the production deploy job
PORT=3000
DATABASE_URL=postgres://ledger@db.prod.internal:5432/ledger
ENV
cat > src/config.js << 'JS'
const DEFAULT_DATABASE_URL = 'postgres://ledger@127.0.0.1:5432/ledger';

export function loadConfig(env = process.env) {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    console.warn('database url not set, falling back to default');
  }
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl: databaseUrl ?? DEFAULT_DATABASE_URL,
  };
}
JS
cat > src/db.js << 'JS'
import net from 'node:net';

// Opens a raw TCP connection to the database host; the real driver is wired in elsewhere.
export function connect(databaseUrl) {
  const { hostname, port } = new URL(databaseUrl);
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: hostname, port: Number(port) }, () => resolve(socket));
    socket.on('error', (err) => reject(new Error(`connect ${err.code} ${hostname}:${port}`)));
  });
}
JS
cat > src/server.js << 'JS'
import { createServer } from 'node:http';
import { loadConfig } from './config.js';
import { connect } from './db.js';

const config = loadConfig();

createServer(async (req, res) => {
  try {
    const socket = await connect(config.databaseUrl);
    socket.end();
    res.writeHead(200).end('ok');
  } catch (err) {
    console.error(`Error: ${err.message}`);
    res.writeHead(500).end('database error');
  }
}).listen(config.port);
JS
cat > tests/config.test.mjs << 'JS'
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

test('reads the database url from the environment', () => {
  const config = loadConfig({ DATABASE_URL: 'postgres://u@db.example:5432/x' });
  assert.equal(config.databaseUrl, 'postgres://u@db.example:5432/x');
});

test('uses the port from the environment', () => {
  assert.equal(loadConfig({ PORT: '4000', DATABASE_URL: 'postgres://u@h:1/x' }).port, 4000);
});
JS
git add -A
git commit -qm "release: v1.4.0"
git tag v1.4.0

# 1. docs, unrelated
cat >> README.md << 'MD'

## Running the tests

    npm test
MD
git add -A
git commit -qm "docs: add a note on running the tests"

# 2. the env var rename, deploy files not updated
cat > src/config.js << 'JS'
const DEFAULT_DATABASE_URL = 'postgres://ledger@127.0.0.1:5432/ledger';

export function loadConfig(env = process.env) {
  const databaseUrl = env.DB_URL;
  if (!databaseUrl) {
    console.warn('database url not set, falling back to default');
  }
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl: databaseUrl ?? DEFAULT_DATABASE_URL,
  };
}
JS
sed -i 's/DATABASE_URL: /DB_URL: /; s/{ DATABASE_URL:/{ DB_URL:/' tests/config.test.mjs
sed -i 's/{ PORT: .4000., DATABASE_URL:/{ PORT: '"'4000'"', DB_URL:/' tests/config.test.mjs
git add -A
git commit -qm "refactor(config): use the shorter DB_URL name for the database setting"

# 3. lint fix, unrelated
cat > src/db.js << 'JS'
import net from 'node:net';

// Opens a raw TCP connection to the database host; the real driver is wired in elsewhere.
export function connect(databaseUrl) {
  const { hostname, port } = new URL(databaseUrl);
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: hostname, port: Number(port) }, () => resolve(socket));
    socket.on('error', (err) => {
      reject(new Error(`connect ${err.code} ${hostname}:${port}`));
    });
  });
}
JS
git add -A
git commit -qm "style: brace the error handler body (lint)"

# 4. version bump for the next release, unrelated
sed -i 's/"version": "1.4.0"/"version": "1.5.0-rc.1"/' package.json
git add -A
git commit -qm "chore: bump version to 1.5.0-rc.1"
