#!/usr/bin/env node
// Distil an agent session export (JSONL, or one JSON document) to what a reader needs to learn
// from it: what the people said, what the agent said, one line per tool call, and failed tool
// results. Successful tool output is reduced to its size; system prompts and hidden reasoning are
// dropped. They are most of the bytes and none of the procedure. Record numbers are source line
// numbers, so any dropped detail can be read back from the original file.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TEXT_MAX = 2000; // a correction or an answer fits; a pasted log does not
const OUT_MAX = 200_000; // what a reader can take in one pass; the source holds the rest
const CALL_MAX = 200; // enough to recognise the command or the file being edited
const ERROR_MAX = 300; // the first lines of a failure name its cause
const USAGE = `usage: node distill.mjs <session.jsonl | session.json>
Prints one line per part kept: [n] USER: … | [n] AGENT: … | [n] TOOL name input | [n] ERROR … |
[n] RESULT size, where n is the record's line number in the source. A long message keeps its
start and its end. Output stops at 200,000 bytes and says where. The saving goes to stderr.
Exit 2: no path given, or the file holds no JSON records (read such a file directly).`;

const clip = (s, max) => (s.length > max ? `${s.slice(0, max)} [+${s.length - max} chars]` : s);
const ends = (s, max) => (s.length > max ? `${s.slice(0, max * 0.75)} [+${s.length - max} chars] ${s.slice(-max * 0.25)}` : s);
const failed = (p, body) => p.is_error || p.isError || p.error || /^(error|failed)$/.test(p.status ?? '') || /"exit_?code"\s*:\s*-?[1-9]/i.test(body);
const flat = v => (typeof v === 'string' ? v : JSON.stringify(v ?? '')).replace(/\s+/g, ' ').trim();
const SPEAKER = { user: 'USER', human: 'USER', assistant: 'AGENT', model: 'AGENT', ai: 'AGENT' };

function records(text) {
  try {
    const doc = JSON.parse(text);
    const list = Array.isArray(doc) ? doc : doc?.messages;
    if (Array.isArray(list)) return list.map((value, i) => ({ n: i + 1, value }));
  } catch { /* not one document: fall through to one record per line */ }
  return text.split('\n').map((line, i) => {
    if (!line.trim()) return null;
    try { return { n: i + 1, value: JSON.parse(line) }; } catch { return { n: i + 1 }; }
  }).filter(Boolean);
}

/** The parts of one record: its content parts, its tool calls, or the record itself when it is
 * a single event (a call, a result, a reasoning item) rather than a message. */
function partsOf(rec) {
  const msg = [rec.message, rec.payload, rec.item, rec].find(m => m && typeof m === 'object' && (m.role || m.content || m.type));
  if (!msg) return { role: undefined, parts: [] };
  const role = msg.role ?? rec.role ?? rec.type;
  const content = typeof msg.content === 'string' ? [{ text: msg.content }] : Array.isArray(msg.content) ? msg.content : [];
  const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  return { role, parts: content.length || calls.length ? [...content, ...calls] : [msg] };
}

export function distill(text, { maxBytes = OUT_MAX } = {}) {
  const lines = [];
  let size = 0;
  const keep = line => { lines.push(line); size += Buffer.byteLength(line) + 1; };
  const stats = { records: 0, skipped: 0, resultsDropped: 0, bytesIn: Buffer.byteLength(text), bytesOut: 0 };
  for (const { n, value } of records(text)) {
    if (!value || typeof value !== 'object') { stats.skipped++; continue; }
    if (size > maxBytes) { lines.push(`[${n}] STOPPED at the output limit: read the source from line ${n}`); break; }
    stats.records++;
    const { role, parts } = partsOf(value);
    for (const p of parts) {
      const type = String(p.type ?? '');
      if (/result|output$/.test(type) || role === 'tool') {
        const body = flat(p.content ?? p.output ?? p.error ?? p.text);
        if (failed(p, body)) keep(`[${n}] ERROR ${clip(body, ERROR_MAX)}`);
        else { stats.resultsDropped++; keep(`[${n}] RESULT ${body.length} chars`); }
      } else if (/tool_use|tool_call|function_call/.test(type) || p.function) {
        const call = p.function ?? p;
        keep(`[${n}] TOOL ${call.name} ${clip(flat(call.input ?? call.arguments), CALL_MAX)}`);
      } else if (typeof p.text === 'string' && SPEAKER[role] && !/think|reason/.test(type)) {
        const said = flat(p.text);
        if (said) keep(`[${n}] ${SPEAKER[role]}: ${ends(said, TEXT_MAX)}`);
      }
    }
  }
  stats.bytesOut = Buffer.byteLength(lines.join('\n'));
  return { lines, stats };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg === '--help') { console.log(USAGE); process.exit(0); }
  if (!arg) { console.error(USAGE); process.exit(2); }
  const { lines, stats } = distill(readFileSync(arg, 'utf8'));
  if (!stats.records) { console.error(`${arg}: no JSON records found; read the file directly`); process.exit(2); }
  console.log(lines.join('\n'));
  console.error(`${stats.records} records, ${stats.bytesIn} bytes in, ${stats.bytesOut} bytes out, ${stats.resultsDropped} tool results dropped, ${stats.skipped} lines skipped`);
}
