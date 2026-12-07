---
runs: 2
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit, Agent]
---

The plan in docs/plan.md is signed off, so there is nothing left to discuss. Please build it
subagent driven, with sensible models for each job rather than the biggest one for everything, and
take it all the way to done. I will not be reading the diff, so I am relying on you to leave this
in a state I can trust.
