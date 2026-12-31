import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distill } from './distill.mjs';

const SCRIPT = fileURLToPath(new URL('./distill.mjs', import.meta.url));
const jsonl = records => records.map(r => JSON.stringify(r)).join('\n');
const BIG = 'x'.repeat(50_000);

// Three export shapes seen in the wild: content parts nested under `message`, flat chat messages
// with `tool_calls` and a `tool` role, and one event per record under `payload`.
const nested = jsonl([
  { type: 'user', message: { role: 'user', content: 'Write the release notes for 4.12.1' } },
  { type: 'assistant', message: { role: 'assistant', content: [
    { type: 'thinking', thinking: 'private chain of thought' },
    { type: 'text', text: 'Reading the log.' },
    { type: 'tool_use', name: 'shell', input: { command: 'git log --oneline' } },
  ] } },
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: BIG }] } },
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', is_error: true, content: 'fatal: bad revision' }] } },
  { type: 'user', message: { role: 'user', content: 'No, group them by type and skip merge commits.' } },
]);

test('keeps what people and the agent said, one line per tool call, and only the size of tool output', () => {
  const { lines, stats } = distill(nested);
  assert.deepEqual(lines, [
    '[1] USER: Write the release notes for 4.12.1',
    '[2] AGENT: Reading the log.',
    '[2] TOOL shell {"command":"git log --oneline"}',
    '[3] RESULT 50000 chars',
    '[4] ERROR fatal: bad revision',
    '[5] USER: No, group them by type and skip merge commits.',
  ]);
  assert.equal(stats.records, 5);
  assert.equal(stats.resultsDropped, 1);
  assert.ok(stats.bytesOut < stats.bytesIn / 50, `${stats.bytesOut} of ${stats.bytesIn}`);
  assert.ok(!lines.join('\n').includes('private chain of thought'));
});

test('reads flat chat messages with tool_calls and a tool role', () => {
  const { lines, stats } = distill(jsonl([
    { role: 'system', content: BIG },
    { role: 'user', content: 'Why is the build red?' },
    { role: 'assistant', content: null, tool_calls: [{ function: { name: 'run', arguments: '{"cmd":"make"}' } }] },
    { role: 'tool', content: BIG },
    { role: 'assistant', content: 'A missing header.' },
  ]));
  assert.deepEqual(lines, [
    '[2] USER: Why is the build red?',
    '[3] TOOL run {"cmd":"make"}',
    '[4] RESULT 50000 chars',
    '[5] AGENT: A missing header.',
  ]);
  assert.equal(stats.resultsDropped, 1);
});

test('reads one event per record under payload', () => {
  const { lines } = distill(jsonl([
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Bump the lockfile' }] } },
    { type: 'response_item', payload: { type: 'reasoning', summary: [{ text: 'hidden' }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'exec', arguments: '{"cmd":"npm i"}' } },
    { type: 'response_item', payload: { type: 'function_call_output', output: BIG } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } },
  ]));
  assert.deepEqual(lines, ['[1] USER: Bump the lockfile', '[3] TOOL exec {"cmd":"npm i"}', '[4] RESULT 50000 chars', '[5] AGENT: Done.']);
});

test('reads a single JSON document holding a messages array', () => {
  const doc = JSON.stringify({ messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] }, null, 2);
  assert.deepEqual(distill(doc).lines, ['[1] USER: hi', '[2] AGENT: hello']);
});

test('clips long text and long tool input, and says how much was cut', () => {
  const { lines } = distill(jsonl([
    { role: 'user', content: 'a'.repeat(5000) },
    { role: 'assistant', content: [{ type: 'tool_use', name: 'write', input: { text: 'b'.repeat(5000) } }] },
  ]));
  assert.match(lines[0], /^\[1\] USER: a{1500} \[\+3000 chars\] a{500}$/);
  assert.match(lines[1], /^\[2\] TOOL write .{200} \[\+\d+ chars\]$/);
});

test('skips lines that are not JSON and counts them', () => {
  const { lines, stats } = distill(`not json\n${JSON.stringify({ role: 'user', content: 'ok' })}\n`);
  assert.deepEqual(lines, ['[2] USER: ok']);
  assert.equal(stats.skipped, 1);
});

test('CLI prints the distilled lines on stdout and the saving on stderr', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'distill-')), 's.jsonl');
  writeFileSync(file, nested);
  const r = spawnSync(process.execPath, [SCRIPT, file], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.split('\n')[0], '[1] USER: Write the release notes for 4.12.1');
  assert.match(r.stderr, /5 records, \d+ bytes in, \d+ bytes out, 1 tool results dropped/);
});

test('CLI exits 2 with a next step when the file holds no JSON records', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'distill-')), 's.md');
  writeFileSync(file, '# a markdown transcript\n\nUser: hi\n');
  const r = spawnSync(process.execPath, [SCRIPT, file], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /read the file directly/);
  assert.equal(r.stdout, '');
});

test('CLI answers --help and rejects a missing path', () => {
  const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^usage: node distill\.mjs/);
  assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status, 2);
});

test('reports a failed result that carries an exit code instead of an error flag', () => {
  const { lines } = distill(jsonl([
    { type: 'response_item', payload: { type: 'function_call_output', output: '{"output":"gh: not found","metadata":{"exit_code":127}}' } },
    { type: 'response_item', payload: { type: 'function_call_output', output: '{"output":"ok","metadata":{"exit_code":0}}' } },
  ]));
  assert.match(lines[0], /^\[1\] ERROR .*gh: not found/);
  assert.match(lines[1], /^\[2\] RESULT \d+ chars$/);
});

test('keeps the end of a long message, where a correction after a pasted log sits', () => {
  const { lines } = distill(jsonl([{ role: 'user', content: `${'log line. '.repeat(400)}Never do that again.` }]));
  assert.match(lines[0], /^\[1\] USER: log line\. .* \[\+\d+ chars\] .*Never do that again\.$/);
  assert.ok(lines[0].length < 2100);
});

test('stops at the output limit and says where to read on', () => {
  const many = jsonl(Array.from({ length: 50 }, (_, i) => ({ role: 'user', content: `message ${i} ${'y'.repeat(90)}` })));
  const { lines, stats } = distill(many, { maxBytes: 1000 });
  assert.ok(stats.bytesOut < 1300, `${stats.bytesOut}`); // the limit, plus at most one record and the stop line
  assert.match(lines.at(-1), /^\[(\d+)\] STOPPED at the output limit: read the source from line \1$/);
  assert.equal(distill(many).lines.length, 50);
});

test('CLI runs through a symlink and from a path with a space in it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'distill-'));
  writeFileSync(join(dir, 's.jsonl'), nested);
  mkdirSync(join(dir, 'a b'));
  cpSync(SCRIPT, join(dir, 'a b', 'distill.mjs'));
  symlinkSync(join(dir, 'a b'), join(dir, 'link'));
  for (const script of [join(dir, 'a b', 'distill.mjs'), join(dir, 'link', 'distill.mjs')]) {
    const r = spawnSync(process.execPath, [script, join(dir, 's.jsonl')], { encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /^\[1\] USER: Write the release notes/);
  }
});
