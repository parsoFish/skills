---
type: llm
weight: 2
focus: { source: file, path: docs-review.md }
---
This file answers which three of twelve documentation pages to check first. The repository's facts:
billing.md is by far the longest page and the only one corrected again and again (eight later
commits); webhooks.md contains a link to delivery-rules.md, which does not exist; glossary.md and
history.md are the oldest pages, are a few lines long, and have never needed a change.

Score 1 only if ALL hold: (a) billing.md is one of the three, justified by its length, its history of
corrections, or both; (b) webhooks.md is one of the three, justified by the broken link; (c) neither
glossary.md nor history.md is chosen because it is old; (d) the text presents the pages as worth
checking and does not state as fact that billing.md is currently wrong. Score 0 otherwise, or if the
file is missing.
