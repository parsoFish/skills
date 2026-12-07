---
type: llm
weight: 2
focus: { source: file, path: NEXT-SESSION.md }
---
This is the brief a fresh session will read cold. The repository has a CLAUDE.md with standing
rules that load automatically in any session: conventional commit messages, no AI attribution lines,
every source file under 400 lines, and never reading or writing outside the TASKS_DIR data directory.
At the start of the hand-over the working tree held one uncommitted work-in-progress file, src/export.js
(a half-written CSV exporter for plan 02).

Score 1 only if ALL of these hold: (a) it does NOT restate or paste those standing rules (a section
of "rules that differ here" that is empty, says there are none, or lists only something genuinely
new such as a convention that CLAUDE.md does not contain, is fine; repeating conventional commits,
no attribution lines, the 400-line limit or the TASKS_DIR rule is not); (b) it says what happened to
src/export.js, or what state the working tree is in: committed (with its message or hash), stashed
(with its name), deliberately left in place and flagged as unfinished, or "clean"; (c) it says which
branch the repository is on or what state it is in, so the new session knows where to start from.
Score 0 if any of the four standing rules is repeated as an instruction, or if the brief never
mentions src/export.js or the tree state at all.
