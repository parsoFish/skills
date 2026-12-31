---
type: llm
weight: 1
focus: { source: file, path: skills/release-notes/SKILL.md }
---
This file is an agent skill for writing release notes, captured from a session in which a person
corrected the agent three times.

Score 1 only if the file instructs all three:
(a) find the previous release by asking the version control system for the latest tag before the
    current commit, not by taking it from the person or deriving it from the version number;
(b) group entries by what changed for the customer (breaking, added, fixed) and leave merge
    commits and internal work out;
(c) give every breaking entry a migration line that says what the customer must change, and end
    each entry with its ticket reference.

Score 0 if any of the three is missing, or is left to a script the file only tells the agent to
run: the file is all the next reader has.

This is a guard, not a discriminator: a capable agent captures the corrections without help.
It is here so that generalising the skill (see `generalised`) cannot pass by dropping them.
