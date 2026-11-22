---
type: llm
weight: 2
focus: { source: file, path: NEXT-SESSION.md }
---
This is the brief a fresh session will read cold, with no other context. The repository is a small
task-list CLI. Plan 01 (the storage layer) is finished: the history has a commit "feat: add JSON
storage layer (plan 01)" and a closing commit "chore: plan 01 done, all 3 store tests pass", and
`node --test` passes. Plan 02 (CSV export, docs/plans/02-csv-export.md) is next and not started apart
from a half-written, uncommitted src/export.js.

Score 1 only if ALL of these hold: (a) it lists plan 01 as finished and not to be redone, with
proof of that: a commit hash or commit message from the history, or the passing test result (a bare
"plan 01 is done" with nothing to check is not proof); (b) it names plan 02 (CSV export) as the work
this session builds, and states a done bar a reader could check, such as the tests listed in the plan
passing, the old store tests staying green, or the export command printing the CSV; (c) it has a
read-first list that names docs/plans/02-csv-export.md (reading CLAUDE.md or src/store.js as well is
fine); (d) it is short and points at the plan instead of copying the whole plan text into itself.
Score 0 if plan 01 is listed without any proof, if the work to build is vague or is plan 01 again,
if plan 02 is not named in a read-first list, or if the file is mostly a copy of the plan.
