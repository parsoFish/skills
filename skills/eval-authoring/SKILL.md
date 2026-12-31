---
name: eval-authoring
description: Measures whether a skill improves an agent's work by running a task with and without it. Use when writing an eval case for a skill, proving a skill change helps, or re-testing a skill on another model.
license: MIT
---

# Eval authoring

Measures what a skill changes by running one task with the skill installed and again without it.

## 1. Name the difference

Write one sentence: what is true after the run only because the skill was there. If the sentence
will not come, narrow the task until the right answer is knowable in advance.

## 2. Write the case

A case is a folder: `prompt.md`, `fixture.sh`, `graders/*.md`. Read
[references/case-format.md](references/case-format.md) before writing the first file; the shapes
are exact.

- `prompt.md` — the request as a person would type it. It never contains what a grader checks.
- `fixture.sh` — builds the starting repository offline and ends with `git init` and a commit.
  Every fact a grader relies on traces back to a line of this script.
- `graders/fired.md` — the fire indicator: did the skill load. It scores nothing.
- At least one scored grader on what the run produced: a file the skill's convention creates, a
  pattern in a file, or a rubric judged against a file.

## 3. Write the near-miss case

A second folder beside the first: a request that shares the skill's words but belongs elsewhere.
Its grader is `graders/not-fired.md` with `type: not_fired`. Add a scored grader if the request
must still be served. This case is the proof that the skill has a boundary.

## 4. Run both cases

A run starts a headless agent command-line tool, one that `scripts/adapters.mjs` has an entry
for, installed and signed in. Each agent run costs money: ask the user before the first one.
From the working directory, where SKILL_DIR is this skill's folder:

```
node SKILL_DIR/scripts/run-eval.mjs <caseDir> --skill <skillDir> --collection <dir holding the sibling skills> --max-cost-usd <the most one agent run may spend>
```

The result reports `costUsd`. `--model` picks the model, `--judge-model` a cheaper one for rubrics, `--runs`
overrides the case's run count, `--out` also writes the result to a file; `--help` lists the rest.

## 5. Read the result

- `delta` is `score` minus `without`. That number, not the score, is what the skill is worth.
- `without` is high: the task did not need the skill, or a grader passes for the wrong reason.
  Narrow the fixture or fix the grader; do not lower a threshold.
- `fired` is false: the description did not trigger. Fix the description, not the case.
- `errors` is not empty: a run timed out, failed to start, or found the case or the skill's
  source on the machine, so nothing was measured. Run again with `--keep` and read the kept
  transcripts.
- Near-miss: `score` 1 means the skill stayed out; `others` names the skill that took the request.
- A rubric is one sample per run. Set `runs: 2` or more on a case scored mostly by rubrics.

Re-run when the skill, the case or the model changes: a delta holds for one agent and one model.

## 6. Check the graders against the three traps

- A pattern whose words already appear in the prompt: the run without the skill passes by
  repeating the request. Match the answer, a value only the fixture makes knowable.
- A file-existence check on a path the fixture wrote or the prompt dictated: it passes in both
  runs. Check paths only the skill's convention supplies.
- A pattern or rubric about a file with no file target: it judges the final message instead.

## When not to use

- Writing or restructuring a skill: use `skill-dev`.
- Testing a script's logic: write an ordinary unit test.
- Judging a skill's wording by reading it: that is review, not measurement.
