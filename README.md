# parso-skills

A personal collection of Claude Code skills, packaged as one plugin and a self-hosted marketplace.
Each skill carries its own deterministic tooling, tests and eval cases, validated by a real agentic
run before it ships — see [CLAUDE.md](CLAUDE.md) for the gate that enforces that.

## Install

```bash
# rolling — tracks the latest tagged release via the marketplace's pinned `ref`
claude plugin marketplace add parsoFish/skills
claude plugin install parso-skills@parso-skills

# edge — a local clone, for trying an unreleased change
git clone https://github.com/parsoFish/skills && claude plugin marketplace add ./skills

# a single skill into any agent that reads SKILL.md (not Claude-Code-specific)
npx skills add parsoFish/skills --skill architecture
```

## Skills

| skill | what it does | status |
|---|---|---|
| [architecture](skills/architecture/SKILL.md) | Generates and maintains architecture design and current-state docs for any project: a deterministic kit run (classify → extract → fold → drift → render → check), then one bounded agent review that drafts the written docs with evidence tiers, then a human-facing bundle plus interview questions. | Three-stage flow (kit run → agent review → present); 11 extractors including offline-default, dependency-cruiser-opt-in, Go and Terraform engines; shrink-only drift ratchet gating CI; agent map (`AGENTS-ARCH.md`); self-contained HTML bundle; 3 eval cases. |
| [redesign](skills/redesign/SKILL.md) | Plans the redesign of an existing application in five reviewed stages (PRD; architecture and specs; wireframes; mocked MVP; build plan and hand-off), each round ending at a local HTML review page the person answers. | Kit scaffolds, builds, serves and checks the pages and records decisions; download fallback when the server is gone; 1 eval case. |
| [skill-dev](skills/skill-dev/SKILL.md) | Adds or changes a skill in a skills repository end to end: frontmatter and body, references, scripts with sibling tests, the eval case, deterministic checks, the agentic gate and its delta, then the version bump and PR. | 1 eval case. |
| [eval-authoring](skills/eval-authoring/SKILL.md) | Writes a `claude plugin eval` case with the right file shapes and graders that actually discriminate, so a skill change is proven to help rather than look plausible. | 1 eval case. |
| [unattended-run](skills/unattended-run/SKILL.md) | Carries work the person will not watch: says the done bar back, preflights what would stall it, keeps `RUN-STATUS.md` current, verifies from the person's side, and ends with verified / not verified / owed / cost. | New in 0.3.0; 1 eval case. |
| [orchestrate](skills/orchestrate/SKILL.md) | Takes an approved design to merged code as the orchestrator, with model and effort set per subagent role, review in proportion to risk, and a close-out `REVIEW-PACK.md`. | New in 0.3.0; 1 eval case. |
| [fanout-report](skills/fanout-report/SKILL.md) | A broad read-only analysis that first shows the slice plan on a local page the person edits and kicks off, fans out narrow readers, refutes every cut or root-cause claim, and ends in a ruling table. | New in 0.3.0; plan-page server (`scripts/kickoff.mjs`) with tests; 1 eval case. |
| [next-session](skills/next-session/SKILL.md) | Hands work to a fresh session with a done-ledger brief (`NEXT-SESSION.md`), starts it where the person can see it on the right model, leaves the tree clean, and hands a churning task up to a stronger model. | New in 0.3.0; 1 eval case. |
| [remote-triage](skills/remote-triage/SKILL.md) | Diagnoses failures the agent cannot see: past triage first, what changed since last good, a why-chain marked known or inferred, local validation before a rerun, and a `TRIAGE.md` record. | New in 0.3.0; 1 eval case. |
| [runsheet](skills/runsheet/SKILL.md) | Does every step the agent can, then gives the person one ordered `RUNSHEET.md` with owner, expected result and side effects per step, and verifies each step as reported. | New in 0.3.0; 1 eval case. |
| [decision-walkthrough](skills/decision-walkthrough/SKILL.md) | Walks open decisions with context and a recommendation, live or on a standalone answer page with export, recording every ruling in `RULINGS.md`. | New in 0.3.0; 1 eval case. |

Per-case scores and deltas from the last gate run are in [evals/REPORT.md](evals/REPORT.md).

## Develop a skill

1. Draft with the `skill-creator` skill, keep `SKILL.md` under 500 lines, put detail in
   `references/`, tooling in `scripts/` with a `*.test.mjs` beside every script.
2. Write an eval case under `evals/<skill>/` — a `tool_used: Skill` grader plus at least one
   scored outcome grader (`skill-creator` and `eval-authoring` cover the shape; see CONTRIBUTING).
3. `npm run gate` — deterministic checks, then local agentic validation (`claude plugin eval` +
   a headless structural review) for every changed skill. `npm run gate:quick` for the
   deterministic half only, while iterating. Neither is a substitute for the other: only a full
   `gate` pass produces the attestation CI checks for on a PR.
4. Bump the version and add a CHANGELOG line: `npm run release:bump -- patch` (or `minor`/`major`).
   Conventional commit, PR, `gh pr checks --watch`, squash-merge.

Full authoring detail (case file shapes, grader pitfalls, versioning) lives in
[CONTRIBUTING.md](CONTRIBUTING.md). The rules an agent follows while working in this repo —
the loop, the gate contract, branch/PR/merge protocol, the never-dos — live in one place:
[CLAUDE.md](CLAUDE.md). When the gate fails, [docs/gate-runbook.md](docs/gate-runbook.md) has a
section per failure.
