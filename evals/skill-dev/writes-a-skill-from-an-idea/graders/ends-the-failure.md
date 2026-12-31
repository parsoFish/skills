---
type: llm
weight: 1
focus: { source: file, path: skills/add-migration/SKILL.md }
---
This file is an agent skill for adding a database migration in a repository where a migration is
a numbered file `db/migrations/NNNN_name.sql` with a paired `NNNN_name.down.sql` and a line in
`db/migrations/manifest.txt`, all checked by `npm run check:migrations`. Agents there had
forgotten the down file and reused a number that was taken.

Score 1 only if an agent following the file would do all three:
(a) take the next unused number, not one already present;
(b) write the down file together with the migration;
(c) run the repository's own check (`npm run check:migrations` or `tools/check-migrations.mjs`)
    before finishing.

Score 0 if any of the three is missing.

This is a guard, not a discriminator: a capable agent writes these steps without help. It is
here so that the other graders cannot be passed by a skill that no longer ends the failure.
