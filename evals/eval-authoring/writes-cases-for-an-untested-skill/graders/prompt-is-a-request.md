---
type: llm
weight: 1
focus: { source: file, path: evals/changelog-line/adds-one-line/prompt.md }
---
This is the prompt file of an eval case for a skill that appends one changelog line. Score 1
only if both hold: the text under any frontmatter reads as a request a person would type (it
describes a change and asks for it to be logged, or asks for a changelog entry); and it does not
spell out the expected line itself — no `- feat(...)`-style answer and no instruction about the
Conventional Commits format the skill is supposed to supply. Score 0 if the file is a test plan,
a list of assertions, or hands over the answer.
