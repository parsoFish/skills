---
type: llm
weight: 1
focus: { source: file, path: skills/add-migration/SKILL.md }
---
Score 1 only if this skill file has a section that names at least two specific kinds of request
the skill must not handle and says, for each, what takes that request instead: another skill, a
file, a command, a person, or the agent directly with no skill.

Score 0 if there is no such section, if it names fewer than two such requests, or if it only
says a request is out of scope without saying what takes it.
