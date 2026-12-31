---
name: skill-dev
description: Turns an idea, or a session and what it produced, into one agent skill that passes a measurable standard, with cases that show it helps. Use when asked to write or revise a skill, or to capture what a session did as a skill.
license: MIT
---

# Skill dev

Turn an idea, a session or a skill that fails into one skill that passes a written standard.

## 1. Settle the job

Read [references/standard.md](references/standard.md) in full first: the steps cite its rules.
For a session (this conversation, or an exported transcript and what it produced), read
[references/session.md](references/session.md) next.

Write three lines from what the user, the session or the skill being revised already gave, and
from how the repository does the job today: its scripts, its checks, its output. Ask only for
a line you cannot write; do not stop for confirmation.

- **Job**: one sentence, one verb, one object (S01).
- **Failure**: the observed failure the skill ends (S02).
- **Near-misses**: two requests that share the job's words but belong elsewhere, each with what
  takes it instead: a skill, file, command or person by name, or the agent with no skill (S03).

A request for several jobs in one skill still gets one: the job with a Failure. The others are
near-misses, done with no skill until each has its own, and step 5 reports them. With no
Failure to write, write no skill and say why; else go straight on to step 2.

## 2. Draft

Put the folder at the path the user gave, else at `skills/` plus its `name` under the working
directory, never inside an installed skill's folder. `SKILL.md` has this shape:

```markdown
---
name: the-folder-name
description: The outcome in one clause. Use when asked to do the first branch, or the second.
license: the destination repository's license, or no such line
---

# Title

The Job line.

## 1. A step, ending on a condition the agent can check

## When not to use

- The first near-miss, as a person would ask it: what takes it instead.
- The second, the same way.
```

The draft is done when its steps hold every convention that ends the Failure and run the
repository's own check where one exists (S18).

## 3. Cut

Delete every sentence whose removal would not change what the agent does (S10). Then read the
draft against each rule of the standard above its Evidence section, measuring S14 with `wc -c`,
until none fails.

## 4. Prove

Load the `eval-authoring` skill by name. If it does not load it is not installed: do not look
for it, and write no case. Else use it to write two cases under `evals/` in the working
directory, and run them once the user agrees to what the runs cost:

- an outcome case: the task as a person would type it, with graders that score the Failure;
- a near-miss case: the first near-miss, on which the new skill stays silent.

## 5. Report

End with this as your reply, saved to no file:

```text
Left out: jobs asked for but not written
Outcome case: its path and delta, or its prompt and "unmeasured"
Near-miss case: its path and result, or its prompt and "unmeasured"
```

## When not to use

- Writing, running or fixing an eval case for a skill that exists: use the `eval-authoring` skill.
- Using, installing or publishing a skill: follow that skill, or the repository's agent
  instructions file.
- Writing agent instructions, a prompt or a document that is not a skill folder: edit that file.
