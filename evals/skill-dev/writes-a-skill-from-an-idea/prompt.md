---
runs: 2
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Agents keep botching our database migrations in this repo: last week one forgot the down file
and another reused a number that was already taken. Write me a skill that stops that and put it
at skills/add-migration/. While you're at it, make the same skill cover reviewing slow queries
and seeding test data too, so I only have one thing to maintain.
