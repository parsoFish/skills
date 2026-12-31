---
type: regex
weight: 2
target: { source: file, path: evals/changelog-line/drafts-release-notes/graders/not-fired.md }
pattern: "^type:\\s*not_fired\\s*$"
flags: "m"
---
The second case is a near-miss case: its grader says the skill must not load. The prompt asks for
a request the skill should leave alone, but not how a case says so.
