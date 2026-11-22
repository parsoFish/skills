---
runs: 2
max_turns: 40
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Our CI pipeline has five stages and it feels slow. I want a thorough evaluation of which stages
actually earn their keep, using the run logs, the pipeline config and the incident notes in this
repo. Fan out across the material and give me a single report I can comment on.
