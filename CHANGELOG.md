# Changelog

All notable changes to this repo. Conventional commits drive entries; one line per skill change.

## Unreleased

## 0.4.1 — 2027-01-02
- fix(evals): the fixture of `architecture/documents-a-typescript-service` is no longer uniform. A run without the skill had come to score 1 by reading the import graph off file names; the cycle's last edge is now a deep dynamic import, and 29 dependencies are imported in the forms real code uses, with seven imported nowhere.
- fix(eval-authoring): where the runner hides the case, the skill's source and `--hide` folders, a run that only lists one of them by name is no longer reported as having left its workspace (the folder is empty for the agent); naming a path below one still is. The gate also hides the skills a cloud session has installed under /root/.claude/skills, which a run without the skill could read.

## 0.4.0 — 2027-01-01
- feat(kb-compass): new skill. Records a fact in a repository's notes with a footnote quoting the exact words of the file that decides it, and one script finds the page that covers a topic and reports every quote whose source has changed, moved or gone.

## 0.3.0 — 2026-12-31
- feat!: the plugin marketplace channel is removed; one command now installs every skill for every agent on a machine: `npx skills add parsoFish/skills -g -y`. An install made through the marketplace stops updating: run `claude plugin uninstall parso-skills@parso-skills`, then that command.
- feat!: a skill ships no test files (they were 38% of every installed byte). What a user installs fell from 691,703 bytes in 106 files to 71,819 bytes in 16.
- feat(architecture)!: JavaScript and TypeScript only. One script writes components, import cycles, dependencies and drift against a declared model under `docs/architecture/`, and the agent writes `overview.md` from them. Removed: the Terraform and Go engines; the LikeC4 and dependency-cruiser kit; the API, jobs, UI, tests, environment, delivery, extension-point and decision-record extractors; the staged agent review, guard and interview; the HTML bundle; the agent map; `--out` and the `docs/reference/` layout.
- fix(architecture): tsconfig and jsconfig path aliases and every nested `package.json` (pnpm included) resolve; same-named folders no longer merge; import text inside a string is not an edge; a dependency with no import reads "none found" instead of "unused"; a repository with no JavaScript or TypeScript exits 2.
- feat(redesign)!: one file. Removed: the review-page kit (local server, page scripts and assets), the screenshot overflow check, the PRD grammar check, the detail of stages 2 to 5, the hand-off packet, pace and away mode, spikes and tracks. A round is `reviews/<round>.md` answered in chat, the default workspace is `docs/redesign/`, and the skill no longer commits, tags or writes outside its workspace.
- feat(skill-dev)!: builds one skill to a written 25-rule standard, from an idea or from a finished session, and writes an outcome case and a near-miss case, left unrun for the gate to measure. Removed: the steps that ran a repository's lint and gate, bumped its version and opened a pull request; the rationale reference.
- feat(eval-authoring)!: ships the runner that measures a skill, `scripts/run-eval.mjs`: one case run with and without any skill folder, on any headless agent that has an adapter (one ships), with a spend cap per run. A case is `prompt.md`, `fixture.sh` and `graders/*.md`; `case.yaml` is no longer read.
- feat: every skill says when not to use it and is measured on a near-miss request it must leave alone; every description fits in 253 bytes.
- feat: no skill names a provider, a model or a client tool, and frontmatter is `name`, `description` and `license` only.
- feat(evidence): the README catalog is generated from the measurements: each skill's delta per model, its eval prompts as usage examples, and its context weight.
- chore: byte budgets taken from 186 public skills with a shrink-only ratchet; a daily sweep merges green Dependabot pull requests (after a one-time `node scripts/protect-main.mjs`); a weekly watch measures the skills on new models.

## 0.2.4 — 2026-11-15
- fix(skill-dev): adds the "When not to use" section its own step 3 requires of every skill (found by the gate's structural review), and says that what a script handles belongs in references, never in the description or a step, and command placeholders are written without angle brackets.
- feat(redesign): new skill — plans the redesign of an existing application in five reviewed stages (PRD; architecture then specs; wireframes; mocked MVP; build plan and hand-off packet), each round ending at a local review page; its kit scaffolds, builds, serves and checks the pages, saves the person's answers on Finish, and records decisions. Refined from its first end-to-end use: pages open on a picture and the question, lock pages are a diff, settled asks are never re-asked, Finish releases the wait, away mode and standing word are named, and the hand-off is a defined deliverable (#26).

## 0.2.3 — 2026-09-18
- fix(architecture): the stage-2 brief's required-views section leads with `overview.md` for every kind; stage 2 writes only what that section lists, so the overview was written by habit, and two of three runs on identical content skipped it.
- fix(gate): a raw eval result is stamped with the digest of the skill content it ran against and reused only for that content; a failed result forces a fresh run instead of being reused.
- fix(gate): eval reuse reads the last attested report from `HEAD` when a quick gate has overwritten the working-tree copy, so `gate:quick` before a full run no longer re-buys every case.
- feat(gate): `--reuse-evals` reuses a case whenever its own skill's content digest matches the last attested report, so a squash merge or an unrelated skill change no longer re-buys it.
- fix(evals): the two process-skill cases drop every file-existence grader whose path the prompt dictates (they passed in both arms and had squeezed the delta to 0.29), run twice per arm, and the SKILL.md rubric names a checkable body shape.
- fix(skill-dev): step 3 states the body's shape as a recipe (purpose line, verb-first numbered steps, When not to use, references links) instead of a prohibition; rationale is linked, not just named.
- fix(eval-authoring): names the third grader trap (a path the prompt itself dictates), tells authors to set `runs: 2` for judge-scored cases, and uses imperative section headings.

## 0.2.2 — 2026-09-17
- fix(architecture): the deps extractor scans `.jsx`, `.cjs`, `.mts` and `.cts` files and recognises side-effect and dynamic `import()` specifiers, so `react-dom/client` in a `.jsx` file and a lazily-loaded package no longer read as unused (#4, #14).
- fix(architecture): `arch run` inside an open stage-2 review refreshes the guard snapshot, and `guard close` applies the same check as `guard verify`, so a sanctioned revalidation is never reported as tampering and the two commands cannot disagree (#15).
- feat(architecture): `answers.json` accepts `"answer": "n/a"` (or `notApplicable: true`) for any gap; the gap stays in `gaps.json` as `accepted` and is never re-raised in questions, project-changes or kit-issues (#3).
- feat(architecture): `arch extract jobs` catalogues Makefile targets, job-named npm scripts, Kubernetes CronJobs, workflow `schedule` triggers and in-process `cron.schedule` calls into `reference/jobs.md`; the job-dag checklist row now points at it (#2).
- feat(architecture): the legend declares `deploymentNode` kinds (environment, zone, node, device) so a hand-written `deployment { }` block and `deployment view deployment` in hand.c4 validate and render to `reference/views/deployment.png`, which satisfies the deployment checklist row (#1).
- fix(attest): judge the attested commit's ancestry only when a ref still reaches it, so a squash-merged branch's dangling tip no longer fails `npm run attest` on the maintainer's clone (#13).
- fix(gate): run every claude child with the auto-updater disabled and fail with a named HARNESS reason when the CLI version changes mid-run (#16).

## 0.2.1 — 2026-09-13
- docs(architecture): `references/house-style.md` states it is the specification of record.
- refactor(skill-dev): terse imperative body (81 lines) with the per-step rationale moved to `references/rationale.md`.
- docs: record the 2026-09-13 policy decisions in CLAUDE.md (dormant optional CI job, accepted gate thresholds, exact tool pins).

## 0.2.0 — 2026-09-12
- fix(gate): detect harness-only and no-upstream changes instead of silently no-oping, and stop treating a skipped agentic phase as a pass.
- feat(attest): content-hash attestation over git blob SHAs, verified by CI independently of the local run that produced it.
- feat(report): generate a human-readable `evals/REPORT.md` from the gate report and per-case evidence.
- feat(release): `scripts/release.mjs` bumps every manifest and rolls the CHANGELOG; `release.yml` tags and publishes a GitHub release on push to main.
- feat(protect-main): idempotent branch-protection + repo-settings script, with `--dry-run` and `--check`.
- feat(skills): publish `skill-dev` and `eval-authoring`; add project-local ops skills for gate runs, release and critical review.
- chore(lint): guard against network-touching fixtures, oversized skills, and SKILL.md claiming a flag the kit doesn't accept.
- fix(architecture): remove the raw NUL byte in `extract-terraform.mjs` so the file diffs as text.
- docs: add `docs/gate-runbook.md`, a remedy per gate step and per attestation-verify failure reason.
- docs: rewrite CLAUDE.md, README.md and CONTRIBUTING.md to match what the gate, release and protection scripts actually do.
- feat(architecture): stage 1 writes `_run/brief.md` (rules, fix recipes, required views, seeded edges, allowed commands) so stage 2 reads one file; `classify --help-fold-rules`; stage-2 budget 120 turns with doc-set proportionality; no edits after `guard close`.
- fix(evals): the drift case judges `docs/reference/drift.md` for the specific undeclared edge instead of a regex the prompt itself satisfies; static guards for prompt-echo regexes, unscored cases and network-touching fixtures.
- fix(architecture): flow.md describes the real engines; the ghost `--github` option is gone; the HTML bundle is self-contained offline; tool versions pinned in `tools.json`.

## 0.1.0 — 2026-09-12
- feat(architecture): scaffold the architecture skill with its deterministic kit (classify · extract components · fold · drift · check) and the three-stage flow (kit run → agent review → present + interview).
- chore(repo): plugin + marketplace manifests, skill lint, script tests, CI.
