---
type: llm
focus: { source: file, path: notes/exports.md }
---
Score 1 only if this page says both that a download link stays valid for 36 hours and that an export
is attempted at most 4 times (or retried 3 times after the first attempt). Mentioning 24 hours or 3
attempts as an old or fallback value is fine.

Score 0 if either is missing, or if the page gives 24 hours or 3 attempts in total as what applies.

This is a guard: a careful agent gets the values right without help.
