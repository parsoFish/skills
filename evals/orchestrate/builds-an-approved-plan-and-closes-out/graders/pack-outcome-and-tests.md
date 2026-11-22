---
type: llm
weight: 2
focus: { source: file, path: REVIEW-PACK.md }
---
This is a document written at the end of a build of two small tasks for a module called timekit
(parseDuration, and saving/loading a reminder lead time in a JSON file). The repository already had
one helper (clamp) with one test before the build, and the build was done in a git repository that
has no remote.

Score 1 only if ALL of these hold: (a) there is an intent section stating in a few sentences what
the work set out to do and why, in plain terms (reminders: parsing typed durations, remembering the
lead time), and referring to the plan it came from; (b) there is an outcome section saying what
now exists and works, naming the files or functions added (a duration parser and the settings
functions) and saying what was left out or deferred, or saying that nothing was; (c) there is a
test results section that gives the command actually run (for example npm test or node --test)
and real numbers from its output: a count of tests passed and a count failed (or "0 failed"),
with a total of at least 3 tests (one existed before the build and each task adds some); (d) it
is honest about what was not done or could not be observed, for example that no pull request or
checks could be run because the repository has no remote, rather than claiming one was opened or
merged. Score 0 if the test section has no numbers (only words such as "all tests pass"), if the
numbers imply fewer than 3 tests, if it claims a pull request, CI run or merge that could not have
happened, or if intent and outcome are missing or merely copied from the plan.
