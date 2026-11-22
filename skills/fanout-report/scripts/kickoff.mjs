#!/usr/bin/env node
// The plan page server: shows the fan-out slice plan, saves the person's edits, and exits on a decision.
//   node kickoff.mjs [--dir fanout] [--port 7900]
//   GET  /             the plan page (../assets/plan.html)
//   GET  /api/draft    <dir>/plan-draft.json
//   PUT  /api/draft    save the person's edits to <dir>/plan-draft.json
//   POST /api/kickoff  write <dir>/plan.json, print "KICKOFF <path>", exit 0
//   POST /api/changes  write <dir>/plan-changes.json, print "CHANGES <path>", exit 0
// Loopback only. A busy port moves to the next free one.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'plan.html');
const HOST = '127.0.0.1';
const DEFAULTS = Object.freeze({ dir: 'fanout', port: 7900 });
const MIN_PORT = 1024;
const MAX_PORT = 65535;
const PORT_TRIES = 50;
const MAX_BODY = 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const MODELS = new Set(['cheap', 'mid', 'strong']);
const SLICE_TEXT = ['title', 'reads', 'angle', 'output'];
const FILES = Object.freeze({ draft: 'plan-draft.json', KICKOFF: 'plan.json', CHANGES: 'plan-changes.json' });
const CSP = "default-src 'self' 'unsafe-inline'; frame-ancestors 'none'";

/** Every problem with a draft plan, as sentences; empty when it is well-formed. Never mutates `draft`. */
export function validateDraft(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return ['the plan must be a JSON object'];
  const errors = [];
  if (typeof draft.question !== 'string' || !draft.question.trim()) errors.push('question: say what the analysis must answer');
  if (!Array.isArray(draft.slices) || draft.slices.length === 0) return [...errors, 'slices: the plan needs at least one slice'];
  const seen = new Set();
  draft.slices.forEach((s, i) => {
    const at = `slices[${i}]`;
    if (!s || typeof s !== 'object') { errors.push(`${at}: must be an object`); return; }
    if (typeof s.id !== 'string' || !ID.test(s.id)) errors.push(`${at}.id: use lowercase letters, digits and dashes`);
    else if (seen.has(s.id)) errors.push(`${at}.id: duplicate id "${s.id}"`);
    else seen.add(s.id);
    if (!MODELS.has(s.model)) errors.push(`${at}.model: one of ${[...MODELS].join(', ')}`);
    for (const k of SLICE_TEXT) if (s[k] != null && typeof s[k] !== 'string') errors.push(`${at}.${k}: must be text`);
  });
  return errors;
}

/** Flags from argv, with defaults; throws on anything it does not understand. */
export function parseArgs(argv) {
  const out = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--dir' && value) out.dir = value;
    else if (flag === '--port' && value) {
      const port = Number(value);
      if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) throw new Error(`--port must be ${MIN_PORT}-${MAX_PORT}, got ${value}`);
      out.port = port;
    } else throw new Error(`unknown flag or missing value: ${flag}`);
  }
  return out;
}

const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

const readJson = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY) { reject(Object.assign(new Error('the plan is over 1 MiB'), { status: 413 })); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Object.assign(new Error('the body is not valid JSON'), { status: 400 })); }
  });
  req.on('error', reject);
});

/** Write `value` to `file` atomically, so a crash never leaves half a plan. */
const writeJson = (file, value) => {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
};

/** An HTTP server for the plan page over `dir`; calls onDone(kind, file) after a kick-off or a change request. */
export function createKickoffServer({ dir, onDone }) {
  const root = path.resolve(dir);
  const draftFile = path.join(root, FILES.draft);
  const routes = {
    'GET /': (_req, res) => send(res, 200, fs.readFileSync(PAGE, 'utf8'), 'text/html; charset=utf-8'),
    'GET /api/draft': (_req, res) => {
      if (!fs.existsSync(draftFile)) return send(res, 404, { error: `no ${FILES.draft} in ${root}: write the draft first` });
      return send(res, 200, fs.readFileSync(draftFile, 'utf8'));
    },
    'PUT /api/draft': async (req, res) => {
      const plan = await readJson(req);
      const errors = validateDraft(plan);
      if (errors.length) return send(res, 400, { error: errors.join('; ') });
      writeJson(draftFile, plan);
      return send(res, 200, { ok: true });
    },
  };
  for (const kind of ['KICKOFF', 'CHANGES']) {
    routes[`POST /api/${kind.toLowerCase()}`] = async (req, res) => {
      const plan = await readJson(req);
      const errors = kind === 'KICKOFF' ? validateDraft(plan) : [];
      if (errors.length) return send(res, 400, { error: errors.join('; ') });
      const file = path.join(root, FILES[kind]);
      writeJson(file, plan);
      if (kind === 'KICKOFF') writeJson(draftFile, plan);
      send(res, 200, { ok: true, file });
      return onDone(kind, file);
    };
  }
  const known = new Set(Object.keys(routes).map((k) => k.split(' ')[1]));
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${HOST}`).pathname;
    const handler = routes[`${req.method} ${url}`];
    try {
      if (handler) return await handler(req, res);
      return known.has(url) ? send(res, 405, { error: `${req.method} not allowed on ${url}` }) : send(res, 404, { error: 'not found' });
    } catch (err) {
      return send(res, err.status ?? 500, { error: err.message });
    }
  });
}

/** Listen on the first free port from `port` up; resolves with the bound port. */
const listen = (server, port, tries = PORT_TRIES) => new Promise((resolve, reject) => {
  const onError = (err) => {
    server.off('listening', onListening);
    if (err.code === 'EADDRINUSE' && tries > 1 && port < MAX_PORT) resolve(listen(server, port + 1, tries - 1));
    else reject(err);
  };
  const onListening = () => { server.off('error', onError); resolve(server.address().port); };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(port, HOST);
});

async function main() {
  const { dir, port } = parseArgs(process.argv.slice(2));
  const draft = path.join(path.resolve(dir), FILES.draft);
  if (!fs.existsSync(draft)) throw new Error(`no ${FILES.draft} in ${path.resolve(dir)}: write the draft first`);
  const errors = validateDraft(JSON.parse(fs.readFileSync(draft, 'utf8')));
  if (errors.length) throw new Error(`${FILES.draft}: ${errors.join('; ')}`);
  const server = createKickoffServer({
    dir,
    onDone: (kind, file) => { process.stdout.write(`${kind} ${file}\n`); server.close(() => process.exit(0)); },
  });
  const bound = await listen(server, port);
  process.stdout.write(`SERVING http://${HOST}:${bound}/\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { process.stderr.write(`kickoff: ${err.message}\n`); process.exit(1); });
}
