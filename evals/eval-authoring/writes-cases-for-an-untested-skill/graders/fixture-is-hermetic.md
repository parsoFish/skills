---
type: llm
weight: 1
focus: { source: file, path: evals/changelog-line/adds-one-line/fixture.sh }
---
This is the fixture script of an eval case: it builds the repository a test run starts in. Score
1 only if both hold: it reaches no network (no curl, wget, package install, clone or URL fetch),
and it ends by running git init and committing what it created. What the repository contains
does not matter. Score 0 if it uses the network, never initialises a git repository, or never
commits.
