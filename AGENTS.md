# skills — the one file an agent reads first

Small, measured, provider-neutral agent skills. `skills/` is everything a user installs
([README.md](README.md) has the command); the rest is the harness that proves each skill helps
and keeps it small. Node 22.20+, no dependencies, MIT.

## Tenets

1. **Evidence**: every skill has a measured delta (score with it minus without) and a near-miss case it stays out of.
2. **Standard**: one written [standard](skills/skill-dev/references/standard.md), [sourced](tests/skill-dev/sources.md) rule by rule; a skill is built to it from an idea or a finished session.
3. **Neutral**: outside the one agent adapter, `skills/` and `evals/` name no provider, model, client tool, author or this repository. Measured on that one agent so far.
4. **Small**: bytes are budgeted and may only shrink; what no case measures is deleted.
5. **Automated**: dependency updates merge themselves; new models are measured as they appear.
6. **Easy**: the fewest owner actions from idea to merged skill and from new machine to skills in use.

## Layout

    skills/<name>/           PUBLISHED: SKILL.md, references/, scripts/. No tests.
    evals/<skill>/<case>/    prompt.md, fixture.sh, graders/*.md: proof and usage example
    tests/ tests/<skill>/    harness tests; the tests of each skill's scripts
    scripts/                 the gate and the checks it runs; release, protect-main
    automation/              the new-model watch: prompt and helper
    gate.config.json         thresholds, spend cap per run, the models measured
    weight.json              byte budgets, recorded sizes, the ledger of raises
    lint.config.json tools.json   banned terms; exact pins of external tools

## Add or change a skill

1. On a branch, ask for the skill: from an idea, or "capture what this session did as a skill".
   `skill-dev` drafts it to the standard and, through `eval-authoring`, writes an outcome case
   and a near-miss case (an agent without them reads both `SKILL.md` under `skills/`), left
   unrun: step 2 measures them. A script's test is written first, in `tests/<skill>/`.
2. `npm run gate`: lint, tests and weight, then every case whose skill, case or runner changed
   is run with and without the skill (this costs money; the rest is reused), then the report
   and the README catalog. `--skill <name>`, `--case <name>` and `--force` narrow or repeat
   it; `--max-cost-usd <n>` caps the run; a capped or killed gate continues where it stopped.
   A new skill or case fails `weight` until its size is recorded: the raise under Weight.
3. `npm run release:bump -- <patch|minor|major> "<changelog line>"`: the gate says when it is due.
4. Commit the change with `evals/`, `README.md`, `CHANGELOG.md`, `package.json`, `weight.json`.
5. `gh pr create --fill`, then `gh pr merge --auto --squash --delete-branch`, which waits for
   the two required checks once auto-merge is on (see Automation). A push to main proves the
   install, tags the version and releases it.

A failing line is looked up in [docs/gate-runbook.md](docs/gate-runbook.md).

## The gate

A case passes when `score >= threshold`, `delta >= minDelta`, the skill loaded and no run
errored; a near-miss case passes when the skill stayed out and the request was still served.
Thresholds live in `gate.config.json` only; a change is judged by the base commit's where
they are stricter, and on its primary model. Evidence is keyed by agent, model and content (the
skill, the case, the runner): merging needs the primary model; `--model <id>` records another
and decides nothing. CI spends nothing: `deterministic` is `npm run check`; `attested`
recomputes the keys and re-applies the thresholds (`npm run attest` locally).

## Weight

`npm run weight` measures each skill in bytes: description (always in context), `SKILL.md` body
(on use), references (on demand), scripts (on disk), against budgets taken from 186 public
skills; what tools write (evidence, the catalog) is not counted. A recorded size may only
fall: after shrinking, `node scripts/weight.mjs --update`. Growth, a new skill or case
included, is a decision with a name on it, kept in `weight.json` for good; it lifts no budget:

    node scripts/weight.mjs --raise --who <name> --why "<reason>"

A file in a skill that nothing names fails; so does a test inside a skill.
`npm run ablate -- <skill> --dry-run` plans the measured cut: what goes without lowering a score.

## Automation

- **Dependency updates**: `.github/workflows/dependabot-merge.yml` merges one green Dependabot
  pull request a day and asks for a rebase of those behind. It works once the owner has run
  `node scripts/protect-main.mjs`: main's protection, auto-merge and the sweep's token.
- **New models**: a weekly scheduled agent session whose whole prompt is "Read
  automation/model-watch.md in this repository and do exactly what it says." It measures the
  skills on a model with no evidence and opens a pull request; it never edits a skill or
  merges. No API key lives here.
- **Not here**: habit tooling and session reviews. This repository is public: nothing derived
  from the owner's sessions is written to it.

## Never

- Never hand-edit evidence: `evals/attest/**`, `evals/REPORT.md`, `evals/ledger.md`, the README
  catalog block, the sizes and raises in `weight.json`. Tools write them.
- Never commit on `main`, `gh pr merge --admin`, or `git add -A`.
- Never merge on the absence of red: `gh pr checks` exits 0 when no check reported.
- Never lower a threshold or lift a budget to pass.
- Never put the network in a `fixture.sh` or a version range in `tools.json`.
- Never add a dependency, a feature flag or a compatibility shim.
- Never edit the runner (`skills/eval-authoring/scripts/`) in passing: every case is re-bought.

Stop and ask the owner before a new external tool, a threshold or budget change, anything that
contradicts this file, or anything that would make a skill specific to one repository.
