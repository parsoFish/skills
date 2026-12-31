---
name: skill-dev
description: Turns an idea, or a session and what it produced, into one agent skill that passes a measurable standard, with cases that show it helps. Use when asked to write or revise a skill, or to capture what a session did as a skill.
license: MIT
---

# Skill dev

Turn an idea or a session into one skill that passes a written standard, with the cases that
prove it.

## 1. Read the standard

Read [references/standard.md](references/standard.md) in full before anything else. The steps
below cite its rule IDs (S01 to S25) instead of repeating them. Its source keys resolve in
[references/sources.md](references/sources.md); open that only to dispute a rule.

## 2. Settle the job

Write these three lines from what the user or the session already gave, then go on without
asking for confirmation. Ask, one question at a time with the answer you recommend, only for a
line you cannot write; with nobody to answer, state your assumption instead.

- **Job**: one sentence, one verb, one object (S01).
- **Failure**: what an agent got wrong, or a person had to correct, in a real run (S02).
- **Near-misses**: two requests that share the job's words but belong elsewhere, and where each
  goes (S03).

A skill does one job even when the request asks for several in one: write the job that has a
Failure, leave the others out of it, and report them as skills to request separately.

If the input is a session (this conversation, or an exported transcript and the output it
produced), read [references/session.md](references/session.md) first: it derives the three lines
from what happened. If it is an existing skill to revise, derive them from its current text.

Stop, and say why, when no Failure can be written, the work will not recur, or a check alone
would end the Failure (propose the check instead).

## 3. Draft

Write `SKILL.md` in this shape (S05 to S13). Its folder is named as its `name` and sits where
the user said, or else under `skills/` in the working directory, wherever this skill itself is
installed. Leave the `license` line out when the destination repository has no license.

```markdown
---
name: the-folder-name
description: The outcome in one clause. Use when asked to do the first branch, or the second.
license: the destination repository's license
---

# Title

The Job line.

## 1. First step, ending on a condition the agent can check

## When not to use

- A near-miss request: where it goes instead.
```

Give work that every run would repeat to a script, test first (S18, S19). Move what only one
branch needs into `references/` (S15).

## 4. Cut

Delete every sentence whose removal would not change what the agent does (S10). Then check each
rule from S01 to S19 against the draft and fix what fails; measure the budgets of S14 with
`wc -c`, counting all of `SKILL.md` as its body.

## 5. Prove

Use the `eval-authoring` skill to write and run two cases (S20 to S24):

- an outcome case: the task as a person would type it, with graders that score the Failure;
- a near-miss case: the first near-miss, on which the new skill stays silent.

Without that skill installed, write no case in any form: the report carries the two prompts and
the word "unmeasured".

## 6. Hand over

- The user said where the skill goes: it is there already. Go no further.
- A skills repository is known (you are in one, or the user or their standing instructions name
  one): add the skill and its cases there on a new branch, in a fresh clone if you are elsewhere,
  follow that repository's agent instructions file, and open a pull request with the report as
  its body.
- Otherwise the skill's folder stays under `skills/` in the working directory, ready to copy.

Make your final reply this report, every line filled. It is the pull request body when there
is one; save it to no file.

```text
Job:
Failure:
Near-misses:
Left out: jobs asked for but not written, each a skill to request
Bytes: name plus description, SKILL.md body, references
Outcome case: its path and delta, or its prompt and "unmeasured"
Near-miss case: its path and result, or its prompt and "unmeasured"
To review: the rules marked review that a second reader should check
Where it is: the pull request, or the folder ready to copy
```

## When not to use

- Writing, running or fixing an eval case on its own: use the `eval-authoring` skill.
- Using, installing or publishing a skill that exists: follow that skill, or the repository's
  agent instructions file.
- Writing agent instructions, a prompt or a document that is not a skill folder: edit that file.
