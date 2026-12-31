#!/usr/bin/env node
// Which models can the agent CLI reach today that still have eval cases without current evidence?
//   node automation/models.mjs [alias...]      default: gate.config.json — the matrix models that are
//                                              not primary, then the aliases under `watch`, in that order
// Prints {agent, models: [{model, aliases, unmeasured}], unavailable, missing}; exits 1 when no alias
// resolved. No API key: a model is "available" when the CLI's alias for the newest of its kind
// resolves to it, which the CLI reports after answering a one-word prompt (cents for all of them). The primary model is never missing: its evidence is the merge gate's, kept by every change.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig, primary, entryId, verifyEvidence } from '../scripts/attest.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AGENT = 'claude';
const ARGV = alias => ['-p', 'ok', '--model', alias, '--output-format', 'json', '--tools', '', '--max-budget-usd', '0.5', '--no-session-persistence', '--strict-mcp-config'];

/** The model that did the work in one `--output-format json` result. */
export function resolved(stdout) {
  const r = JSON.parse(stdout);
  if (r.is_error) throw new Error(String(r.result));
  const [model] = Object.entries(r.modelUsage ?? {}).sort(([, a], [, b]) => b.costUSD - a.costUSD).map(([id]) => id);
  if (!model) throw new Error('the CLI named no model');
  return model;
}

/** The models and aliases to probe for one agent, from the config. */
export const watched = (cfg, agent) => [...new Set([...cfg.matrix.filter(m => m.agent === agent && !m.primary).map(m => m.model), ...(cfg.watch ?? [])])];

/** `probe(alias)` returns a model id or throws; `unmeasured(agent/model)` counts cases still to measure. */
export function watch(agent, aliases, probe, unmeasured) {
  const models = [], unavailable = {};
  for (const alias of aliases) {
    let model;
    try { model = probe(alias); } catch (err) { unavailable[alias] = err.message; continue; }
    const seen = models.find(m => m.model === model);
    if (seen) seen.aliases.push(alias);
    else models.push({ model, aliases: [alias], unmeasured: unmeasured(`${agent}/${model}`) });
  }
  return { agent, models, unavailable, missing: models.filter(m => m.unmeasured).map(m => m.model) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const aliases = process.argv.slice(2), cfg = loadConfig(ROOT);
  const probe = alias => {
    const r = spawnSync(AGENT, ARGV(alias), { encoding: 'utf8', timeout: 180_000, env: { ...process.env, DISABLE_AUTOUPDATER: '1' } });
    if (r.error) throw r.error;
    return resolved(r.stdout);
  };
  const unmeasured = id => (id === entryId(primary(cfg)) ? 0 : verifyEvidence(ROOT, cfg, id).filter(why => /^(no evidence|stale evidence|evidence does not match)/.test(why)).length);
  const found = watch(AGENT, aliases.length ? aliases : watched(cfg, AGENT), probe, unmeasured);
  console.log(JSON.stringify(found, null, 2));
  if (!found.models.length) process.exitCode = 1;
}
