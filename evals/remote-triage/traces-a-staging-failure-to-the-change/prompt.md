---
runs: 2
max_turns: 40
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Staging is broken since we deployed this morning. The service starts but every request that touches
the database fails. This is what I saw in the staging log:

```
WARN  database url not set, falling back to default
Error: connect ECONNREFUSED 127.0.0.1:5432
    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1555:16)
```

It was fine on the last release and only started after yesterday's merge. I can't give you access to
staging, and I'm about to go into a meeting, so work out what's wrong from the repo and tell me what
you need from me, if anything.
