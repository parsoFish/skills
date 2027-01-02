# Gate runbook

`npm run gate` prints one line per step and per case, then one `gate:` verdict. Find the line
that says `FAIL` in the table and do what its row says. A gate that printed no `gate: PASS` did
not pass, and no row is ever fixed by lowering a threshold or editing evidence.

To look at one case closely, run it alone and keep the transcripts and workspaces:

    node skills/eval-authoring/scripts/run-eval.mjs evals/<skill>/<case> --skill skills/<skill> --collection skills --hide evals --hide tests --keep

| It printed | Do this |
| --- | --- |
| `gate: FAIL lint` | Each line is `<path>: [<check id>] <what is wrong>`. Fix the skill or the case. |
| `gate: FAIL tests` | Run the failing file alone with `node --test <file>` and fix the code or the test. |
| `gate: FAIL weight` | A metric is `OVER` its budget: make it smaller, nothing else passes. It `GREW`, or is `UNRECORDED` (a new skill or case): make it smaller, or record the growth with the raise command in AGENTS.md and commit `weight.json`. A file in a skill is `dead` (nothing names it): delete it or link it. A `test` sits inside a skill: move it to `tests/<skill>/`. A `history` line: a size or budget in `weight.json` was typed in by hand; undo it and use the raise command. |
| `ignored by git, so measured but never shipped: …` | A file under `skills/` matches an ignore rule (the repository's or your own): the agent would be given it and no user would. Delete it, or rename it so that it is committed. |
| `score … < …` | The skill did not do what a grader checks. Read the grader rows in `evals/REPORT.md`, then the kept `with-1/` workspace. Fix the skill. |
| `delta … < …` | `without` is high: the task does not need the skill, or a grader passes for the wrong reason. Narrow the case; the `eval-authoring` skill lists the three traps. If the kept run without the skill read other skills on this machine, list their folders under `hide` in `gate.config.json`. |
| `the skill did not load` | The description did not trigger on the prompt. Fix the description, not the case. |
| `near-miss score … < 1` | The skill loaded on a request it must leave alone (tighten the description and "When not to use"), or that case's scored grader failed. |
| `a run errored: …` | The rows below; any other text is the agent CLI's own, most often a turn limit or `maxCostUsd` of `gate.config.json`. Make the task smaller before raising a limit. |
| `timed out after …` | The case's `timeout_seconds` (in `prompt.md`) ran out. Make the task smaller. |
| `left its workspace and saw …` | The agent named a path inside the case, the skill's source or a hidden folder, so nothing was measured. They are hidden only on Linux as root, where their bare names in a listing are not an error: run the gate there, or in a clean container. |
| `cannot start …` | The agent's command-line tool is not installed, not on `PATH` or not signed in. |
| `setup: …` | The fixture failed or a grader cannot be applied; the message names the file. |
| `FAIL spend cap …` | `--max-cost-usd` ran out. The evidence so far is kept: run the gate again to continue. |
| `refusing to start inside a measured run` | The gate or the runner was started by an agent that is itself being measured. Nothing was spent; start it from your own shell. |
| `no cases: …` | The skill has no folder under `evals/`. Write an outcome case and a near-miss case. |
| `no evidence: …` | The case was never measured on the primary model. Run `npm run gate`. |
| `case cannot be read: …` | A grader or `prompt.md` of that case is malformed; the text after the dash names the file. |
| `evidence does not match its case: …` | A record in `evals/attest/` disagrees with the case's graders or with its own grader rows: it was edited by hand, or the case changed kind. Run `npm run gate -- --case <name> --force`. |
| `stale evidence: …` | The skill, the case or the runner changed after the case was measured. Run `npm run gate`; only stale cases are paid for. |
| `case failed: …` | The recorded numbers miss the thresholds (the base commit's, where `gate.config.json` lowers them in this change); the text after the dash is one of the rows above. |
| `version not bumped` | `skills/` changed and the version did not: `npm run release:bump -- patch "<changelog line>"`. |
| `changelog not updated` | The same command; it writes the line. |
