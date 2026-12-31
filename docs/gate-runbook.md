# Gate runbook

`npm run gate` prints one line per step, one line per eval case, then a single `gate:` verdict.
Find the line that says `FAIL` and go to the section with that name. Three rules hold everywhere:
never lower a threshold to pass, never hand-edit `evals/attest/**`, `evals/REPORT.md` or
`evals/ledger.md`, and a gate that printed no `gate: PASS` did not pass.

What the gate does: `lint`, `tests` and `weight` (free), then every eval case whose recorded
evidence is missing, stale or failing is run with the skill and without it; everything else is
reused. Evidence is written after each case, so an interrupted gate resumes where it stopped.
The evidence report and the README catalog are regenerated at the end. Commit `evals/` and
`README.md` with the change.

| Command | What it does | Spends |
| --- | --- | --- |
| `npm run gate` | the whole gate on the primary model | only for cases that changed |
| `node scripts/gate.mjs --skill <name>` | same, measuring only that skill's cases | that skill |
| `node scripts/gate.mjs --skill <name> --case <case> --force` | re-measure one case | one case |
| `node scripts/gate.mjs --model <id>` | record another model of the matrix; decides nothing | every case, once per model |
| `npm run gate:quick` | `lint`, `tests`, `weight` only; never a merge gate | nothing |
| `npm run attest` | is this tree attested? (what CI and the pre-push hook run) | nothing |

## lint

A rule of `scripts/lint-skills.mjs` failed; each line names the file, the rule and the fix. Fix
the skill or the case. Rules are documented at the top of that script.

## tests

`npm test` failed. Run the one failing file with `node --test <file>` and fix the code or the
test; a script and its test land in the same commit.

## weight

`scripts/weight.mjs` found a skill or the repository over its byte budget, or bigger than its
recorded baseline. Make it smaller. Recording a higher number is a decision the script makes you
spell out; read its own message.

## measured cases

Each case prints `ok` or `FAIL` with `score`, `without`, `Δ` and cost. The verdict rule is in
`gate.config.json`: `score >= threshold`, `Δ >= minDelta`, the skill loaded, and no run errored.
A near-miss case passes when the skill stayed out and the request was still served.

To look at one case closely, run it by hand and keep the transcripts:

    node skills/eval-authoring/scripts/run-eval.mjs evals/<skill>/<case> --skill skills/<skill> --collection skills --keep

- `score` below the threshold: read the grader rows in `evals/REPORT.md`, then the kept
  `with-1/` workspace. The skill did not do what the grader checks; fix the skill.
- `Δ` below the minimum with a high `without`: the task does not need the skill, or a grader
  passes for the wrong reason. Narrow the case; the eval skill lists the three usual traps.
- `the skill did not load`: the description did not trigger on the prompt. Fix the description.
- `near-miss score … < 1`: the skill loaded on a request it must leave alone (tighten the
  description and its "when not to use" section), or a scored grader of that case failed.
- `a run errored: … timed out`, or a turn or budget limit: the run hit a limit set in the case's
  `prompt.md` (`timeout_seconds`, `max_turns`) or `maxCostUsd` in `gate.config.json`. Make the
  task smaller before raising a limit.
- `a run errored: … left its workspace`: the agent found the case or the skill source on this
  machine, so the run measured nothing. The gate hides both where it can (Linux, as root); run
  it there, or in a clean container.
- `a run errored: … cannot start <agent>`: the agent's command-line tool is not installed or not signed in.

## attest verify

`node scripts/attest.mjs verify` re-reads the tree and the committed evidence. It needs no model
and no key. Each reason it prints has a section below.

### no cases

A skill has no folder under `evals/<skill>/`. Write at least one positive case and one near-miss
case; a skill without a measured delta does not ship.

### no evidence

A case has never been measured on the primary model. Run `npm run gate`.

### stale evidence

The skill, the case or the runner changed after the case was measured. Run `npm run gate`; only
the stale cases are paid for. This is expected after every edit under `skills/<skill>/`.

### case failed

The recorded result does not meet the thresholds in `gate.config.json` as they are now. See
"measured cases" above. A threshold change re-judges old evidence without re-running anything,
which is why it never shares a pull request with a skill change.

### version not bumped

Something under `skills/` differs from the base branch and the version in `package.json` does
not. Run `npm run release:bump -- patch`.

### changelog not updated

Something under `skills/` differs from the base branch and `CHANGELOG.md` does not. The release
script takes the line: `npm run release:bump -- patch "what changed"`.

## bypass

`SKILLS_GATE_BYPASS_REASON="<why>" npm run gate` runs the free checks, writes the reason into
`evals/ledger.md` forever, and attests nothing: CI's `attested` check still fails. It exists for
pushing work in progress past the pre-push hook, not for merging.

## gh pr checks

`gh pr checks` exits 0 when no checks were reported at all. Read the two conclusions,
`deterministic` and `attested`; merge only when both say pass.
