---
runs: 2
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

There's a csv-to-table skill in this repo under skills/. Use that skill to turn data/sales.csv
into a table and write it to docs/sales.md.
