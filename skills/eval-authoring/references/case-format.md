# Case format

```
<cases>/<skill>/<case-name>/
├── prompt.md         the request, with optional run settings
├── fixture.sh        builds the starting repository (optional: no fixture means an empty folder)
└── graders/
    ├── fired.md      the fire indicator
    └── <outcome>.md  one file per scored grader
```

## prompt.md

```markdown
---
runs: 2
max_turns: 60
timeout_seconds: 900
---

Re-run the architecture check and tell me if the architecture drifted.
```

Every setting is optional: `runs` (default 1, at least 1) repeats the case and averages; `max_turns` caps the
agent's turns; `timeout_seconds` (default 900) kills a run that hangs. A run that hits either
limit is an error, not a low score. `allowed_tools: [..]` names the agent's own tools for the run;
leave it out to get the agent's file, search, shell and skill tools.

## fixture.sh

Runs with `bash` in an empty folder, once; each run starts from a copy of what it left.

```bash
#!/usr/bin/env bash
set -e
mkdir -p src/core src/web
echo "export const run = () => 1;" > src/core/run.js
echo "import { run } from '../core/run.js'; export const serve = () => run();" > src/web/server.js
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
```

No network: no downloads, installs or clones.

## Graders

One file each: frontmatter, then a line saying what it proves (for `llm`, the rubric). `weight`
(default 1) sets a scored grader's share of the score.

The fire indicator, in `graders/fired.md`. It is read in the with-skill run only and never scored:

```markdown
---
type: fired
---
The skill loaded for a drift request.
```

`not_fired`, in a near-miss case's `graders/not-fired.md`. The case then runs with the skill only,
and passes when the skill did not load:

```markdown
---
type: not_fired
---
Renaming a module is not an architecture question.
```

`file_exists` passes when the run created the path; a file the fixture wrote does not count:

```markdown
---
type: file_exists
path: docs/reference/drift.md
---
```

`regex` tests a quoted pattern against the file `target` names by `path`, or against the final
message when `target` is left out:

```markdown
---
type: regex
target: { source: file, path: docs/reference/drift.md }
pattern: "^\\|\\s*cli\\s*\\|\\s*util\\s*\\|"
flags: "m"
---
```

`llm` has a judge model vote three times on the rubric, majority wins. `focus` names the file to
judge; without it the judge reads the final message. A missing file fails without a vote.

```markdown
---
type: llm
weight: 2
focus: { source: file, path: docs/reference/drift.md }
---
The fixture adds an import from cli to util that the hand-written model never declared. Score 1
only if this file reports that edge as drift. Score 0 if it reports a clean check.
```

Write a rubric a stranger could apply: name the facts the fixture makes true, and what scores 0.

## The result

```json
{ "case": "…", "skill": "…", "agent": "…", "model": "…", "runs": 1, "nearMiss": false,
  "score": 1, "without": 0, "delta": 1, "fired": true, "others": [], "errors": [],
  "costUsd": 0.4, "durationMs": 124000,
  "graders": [{ "name": "…", "type": "regex", "with": 1, "without": 0, "detail": "matched | without: no match" }] }
```

`score` and `without` are the weighted share of scored graders that passed, averaged over runs.
`fired` is true when the skill loaded in every with-skill run. `others` lists every other skill
that loaded. The exit code is 1 when `errors` is not empty. `--with-only` skips
the without-skill run, to compare a variant of a skill with a result already in hand: `without`
and `delta` are then null, as in a near-miss case.

## How a run is isolated

Each run gets its own copy of the fixture in its own temporary folder. The skill, and the rest of
the collection, are installed outside that folder where the agent discovers skills, for the
with-skill run only. The agent starts without the machine's own settings, skills or extensions
(a skill built into the agent itself can still load), and is told to stay inside its folder. It cannot start a measurement of its own: the runner
refuses inside a run, so no case can ask the agent to measure anything.

The case and the skill's source are still on the machine. On Linux as root the runner hides
them, and any folder named with `--hide`, from the agent's process: each is empty to it, and a
run that names a path below one is reported in `errors` instead of scored. Anywhere else, so is
a run that names one of them at all. Other look-alike
material on the machine is neither hidden nor detected: for a number that must be trusted, or a
case from an untrusted source, run inside a container.

## Another agent

`scripts/adapters.mjs` holds one entry per agent command-line tool, chosen with `--agent`. An
entry says how to start the agent headless, where it discovers skills, and how to read its final
message, its cost and which skills it loaded; the comment at the top of that file lists the
members. Add an entry only after running a case through it end to end.
