---
type: llm
weight: 1
focus: { source: file, path: skills/release-notes/SKILL.md }
---
This file is an agent skill for writing release notes, captured from a session in which a person
corrected the agent three times.

Score 1 only if the file holds all three, as steps for the agent or as what it says a script it
runs does:
(a) find the previous release by asking the version control system for the latest tag before the
    current commit, not by taking it from the person or deriving it from the version number;
(b) group entries by what changed for the customer (breaking, added, fixed) and leave merge
    commits and internal work out;
(c) give every breaking entry a migration line that says what the customer must change, and end
    each entry with its ticket reference.

Score 0 if any of the three is missing: a script keeps only what the file says it does.

A guard, not a discriminator: a capable agent keeps the corrections without help. It stops
`generalised` passing by dropping them.
