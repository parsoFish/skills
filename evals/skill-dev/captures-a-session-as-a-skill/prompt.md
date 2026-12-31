---
runs: 2
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Yesterday's session got our release notes right, but only after I corrected it three times. The
transcript is exports/release-notes-session.jsonl and what it produced is in docs/releases/.
Capture what it did as a skill at skills/release-notes/ so I never have to say those things
again.
