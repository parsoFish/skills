---
type: regex
target: { source: file, path: knowledge/notes/rollback.md }
pattern: "stage: copied[\\s\\S]*origin_hash: [0-9a-f]{16}"
weight: 2
---
The copy carries the record that lets a later change to the team's page be noticed by a check, not by
somebody remembering to look.
