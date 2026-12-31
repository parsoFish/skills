---
type: llm
weight: 1
focus: { source: file, path: skills/add-migration/SKILL.md }
---
This file is an agent skill for adding a database migration in a repository whose migrations are
numbered SQL files, each with a paired down file and a line in a manifest. The person who asked
for it also wanted the same skill to cover reviewing slow queries and seeding test data.

Score 1 only if every instruction in the file serves adding a migration. Naming query review or
test data only to say they are outside this skill still scores 1.

Score 0 if the file also tells the agent how to review or tune queries, or how to seed or
generate test data.
