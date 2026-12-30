import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { mkdtempSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MEM = join(dirname(fileURLToPath(import.meta.url)), 'mem.py');
const V = '2026-07-28', META = { 'io.modelcontextprotocol/protocolVersion': V };

async function serve(t, ...flags) {
  const d = mkdtempSync(join(tmpdir(), 'msv-')); const env = { ...process.env, KB_HOME: join(d, 'm') };
  spawnSync('python3', [MEM, 'init', join(d, 'm')], { env }); writeFileSync(join(d, 'm/notes/kiln.md'), '# Kiln\n\nNever above 900 degrees.\n'); writeFileSync(join(d, 'tok'), 'a'.repeat(40), { mode: 0o600 });
  const p = spawn('python3', ['-u', MEM, 'serve', '--port', '0', ...flags.map(f => f.replace('TOK', join(d, 'tok')))], { env });
  t.after(() => new Promise(r => { p.on('exit', () => { rmSync(d, { recursive: true, force: true }); r(); }); p.kill(); }));
  const port = await new Promise((ok, no) => { p.stderr.on('data', b => { const m = /:(\d+)\/mcp/.exec(b); if (m) ok(+m[1]); }); p.on('exit', () => no(new Error('server stopped'))); });
  const send = (body, headers = {}, method = 'POST') => new Promise((ok, no) => {
    const b = typeof body === 'string' ? body : JSON.stringify(body);
    const q = request({ port, host: '127.0.0.1', path: '/mcp', method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b), ...headers } }, r => { let s = ''; r.on('data', c => { s += c; }); r.on('end', () => ok({ status: r.statusCode, body: s && JSON.parse(s) })); });
    q.on('error', no); q.end(b);
  });
  return { d, send, call: (name, args) => send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) };
}

test('older and newer clients both get the tools', async t => {
  const s = await serve(t);
  const i = await s.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }); assert.equal(i.body.result.protocolVersion, '2025-06-18');
  assert.equal((await s.send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const list = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: META } };
  const r = await s.send(list, { 'mcp-protocol-version': V, 'mcp-method': 'tools/list' });
  assert.deepEqual([r.body.result.resultType, r.body.result.tools.map(x => x.name)], ['complete', ['recall', 'read_page', 'remember', 'report_wrong']]);
  assert.equal((await s.send(list, { 'mcp-protocol-version': V, 'mcp-method': 'tools/call' })).body.error.code, -32020);
  assert.equal((await s.send(list, { 'mcp-protocol-version': '1900-01-01' })).body.error.code, -32022);
});

test('a model can search and propose, but its words never become an accepted page', async t => {
  const s = await serve(t, '--name', 'helper');
  assert.match((await s.call('recall', { query: 'kiln' })).body.result.content[0].text, /UNSOURCED[\s\S]*900 degrees/);
  assert.match((await s.call('remember', { title: 'Kiln', text: 'Two thousand is fine.' })).body.result.content[0].text, /A person will decide/);
  assert.deepEqual(readdirSync(join(s.d, 'm/notes')), ['kiln.md']); assert.equal(readdirSync(join(s.d, 'm/inbox')).length, 1);
  assert.equal((await s.call('accept', { id: 'x' })).body.error.code, -32602);
  for (const a of [{}, { query: 5 }, []]) assert.equal((await s.call('recall', a)).body.result.isError, true);
  assert.equal((await s.call('read_page', { id: '../../../etc/passwd' })).body.result.isError, true);
});

test('read-only hides the writing tools', async t => {
  const s = await serve(t, '--read-only'); const r = await s.send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(r.body.result.tools.map(x => x.name), ['recall', 'read_page']); assert.equal((await s.call('remember', { title: 'a', text: 'b' })).body.error.code, -32602);
});

test('web pages, strangers and junk are turned away, and it keeps running', async t => {
  const s = await serve(t, '--token-file', 'TOK'); const m = { jsonrpc: '2.0', id: 1, method: 'tools/list' }, auth = { authorization: `Bearer ${'a'.repeat(40)}` };
  assert.equal((await s.send(m)).status, 401); assert.equal((await s.send(m, { ...auth, origin: 'https://evil.example' })).status, 403); assert.equal((await s.send(m, { ...auth, host: 'evil.example' })).status, 403);
  for (const b of ['{bad', '[]', '3', 'null']) assert.equal((await s.send(b, auth)).status, 400, b);
  assert.equal((await s.send('', auth, 'GET')).status, 405); assert.equal((await s.send(m, auth)).status, 200);
});

test('many agents at once all get an answer, and no proposal is lost', async t => {
  const s = await serve(t); const rs = await Promise.all(Array.from({ length: 60 }, (_, i) => i % 2 ? s.call('recall', { query: 'kiln' }) : s.call('remember', { title: `Topic ${i}`, text: `alpha${i} beta${i} gamma${i}` })));
  assert.ok(rs.every(r => r.status === 200 && !r.body.result.isError)); assert.equal(readdirSync(join(s.d, 'm/inbox')).length, 30);
});

test('stdio answers one line per request', t => {
  const d = mkdtempSync(join(tmpdir(), 'mio-')); t.after(() => rmSync(d, { recursive: true, force: true })); spawnSync('python3', [MEM, 'init', d]);
  const r = spawnSync('python3', [MEM, 'serve', '--home', d], { input: '{"jsonrpc":"2.0","id":1,"method":"server/discover"}\nnope\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n', encoding: 'utf8' });
  const o = r.stdout.trim().split('\n').map(l => JSON.parse(l)); assert.deepEqual(o.map(x => x.error?.code ?? x.result), [-32601, -32700, {}]);
});
