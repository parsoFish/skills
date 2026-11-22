import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateDraft, createKickoffServer, parseArgs } from './kickoff.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kickoff.mjs');
const draft = () => ({
  question: 'Which stages earn their keep?',
  corpus: '12 runs',
  slices: [
    { id: 'runs-a', title: 'Runs A', reads: 'logs/a', angle: 'failures', model: 'cheap', output: 'fanout/runs-a.md' },
    { id: 'runs-b', title: 'Runs B', reads: 'logs/b', angle: 'durations', model: 'cheap', output: 'fanout/runs-b.md' },
  ],
  refute: { model: 'strong', brief: 'disprove cuts' },
  writer: { model: 'strong', output: 'reports/r.md' },
  notes: '',
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kickoff-'));

async function withServer(dir, fn) {
  const done = [];
  const server = createKickoffServer({ dir, onDone: (kind, file) => done.push([kind, file]) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { return await fn(base, done); } finally { server.close(); }
}

test('validateDraft accepts a well-formed draft and returns no errors', () => {
  assert.deepEqual(validateDraft(draft()), []);
});

test('validateDraft names each problem: missing question, bad id, duplicate id, bad model, no slices', () => {
  const bad = { ...draft(), question: '', slices: [{ ...draft().slices[0], id: 'Bad Id' }, draft().slices[0], { ...draft().slices[0], model: 'huge' }] };
  const errors = validateDraft(bad);
  assert.ok(errors.some((e) => /question/.test(e)));
  assert.ok(errors.some((e) => /id/.test(e)));
  assert.ok(errors.some((e) => /duplicate/.test(e)));
  assert.ok(errors.some((e) => /model/.test(e)));
  assert.ok(validateDraft({ ...draft(), slices: [] }).some((e) => /slice/.test(e)));
  assert.ok(validateDraft(null).length > 0);
});

test('validateDraft does not mutate its input', () => {
  const d = draft();
  const before = JSON.stringify(d);
  validateDraft(d);
  assert.equal(JSON.stringify(d), before);
});

test('parseArgs reads --dir and --port with defaults, and rejects unknown flags and bad ports', () => {
  assert.deepEqual(parseArgs([]), { dir: 'fanout', port: 7900 });
  assert.deepEqual(parseArgs(['--dir', 'x', '--port', '8000']), { dir: 'x', port: 8000 });
  assert.throws(() => parseArgs(['--nope']), /unknown flag/);
  assert.throws(() => parseArgs(['--port', '80']), /port/);
});

test('serves the page and the draft', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan-draft.json'), JSON.stringify(draft()));
  await withServer(dir, async (base) => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Kick off/);
    const d = await (await fetch(`${base}/api/draft`)).json();
    assert.equal(d.slices.length, 2);
  });
});

test('PUT /api/draft saves a valid edit and refuses an invalid one without touching the file', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan-draft.json'), JSON.stringify(draft()));
  await withServer(dir, async (base) => {
    const edited = { ...draft(), slices: draft().slices.slice(0, 1) };
    const ok = await fetch(`${base}/api/draft`, { method: 'PUT', body: JSON.stringify(edited) });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plan-draft.json'), 'utf8')).slices.length, 1);
    const bad = await fetch(`${base}/api/draft`, { method: 'PUT', body: '{"question":""}' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /question/);
    const junk = await fetch(`${base}/api/draft`, { method: 'PUT', body: 'not json' });
    assert.equal(junk.status, 400);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plan-draft.json'), 'utf8')).slices.length, 1);
  });
});

test('POST /api/kickoff writes plan.json and reports done', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan-draft.json'), JSON.stringify(draft()));
  await withServer(dir, async (base, done) => {
    const res = await fetch(`${base}/api/kickoff`, { method: 'POST', body: JSON.stringify(draft()) });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')).question, draft().question);
    assert.deepEqual(done, [['KICKOFF', path.join(dir, 'plan.json')]]);
  });
});

test('POST /api/changes writes plan-changes.json with the requests and reports done', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan-draft.json'), JSON.stringify(draft()));
  await withServer(dir, async (base, done) => {
    const body = { ...draft(), notes: 'split runs-a by month' };
    const res = await fetch(`${base}/api/changes`, { method: 'POST', body: JSON.stringify(body) });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plan-changes.json'), 'utf8')).notes, 'split runs-a by month');
    assert.equal(done[0][0], 'CHANGES');
  });
});

test('unknown routes and wrong methods are refused', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan-draft.json'), JSON.stringify(draft()));
  await withServer(dir, async (base) => {
    assert.equal((await fetch(`${base}/../../etc/passwd`)).status, 404);
    assert.equal((await fetch(`${base}/api/kickoff`)).status, 405);
    assert.equal((await fetch(`${base}/plan-draft.json`)).status, 404);
  });
});

test('a missing draft is reported clearly', async () => {
  await withServer(tmp(), async (base) => {
    const res = await fetch(`${base}/api/draft`);
    assert.equal(res.status, 404);
    assert.match((await res.json()).error, /plan-draft\.json/);
  });
});

test('the CLI prints its address, and exits 0 printing KICKOFF after a kick-off', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan-draft.json'), JSON.stringify(draft()));
  const child = spawn(process.execPath, [SCRIPT, '--dir', dir, '--port', '7950'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  const address = await new Promise((resolve, reject) => {
    child.stdout.on('data', (b) => { out += b; const m = out.match(/SERVING (http:\/\/127\.0\.0\.1:\d+\/)/); if (m) resolve(m[1]); });
    child.on('exit', (code) => reject(new Error(`exited ${code}: ${out}`)));
  });
  const exited = new Promise((r) => child.on('exit', r));
  await fetch(`${address}api/kickoff`, { method: 'POST', body: JSON.stringify(draft()) });
  assert.equal(await exited, 0);
  assert.match(out, /KICKOFF .*plan\.json/);
});

test('the CLI fails fast with a clear message when the draft is missing', async () => {
  const child = spawn(process.execPath, [SCRIPT, '--dir', tmp(), '--port', '7960'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  child.stderr.on('data', (b) => { err += b; });
  const code = await new Promise((r) => child.on('exit', r));
  assert.equal(code, 1);
  assert.match(err, /plan-draft\.json/);
});
