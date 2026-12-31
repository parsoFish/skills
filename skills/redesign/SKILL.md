---
name: redesign
description: Plans the replacement of an existing application as rounds of decisions the person reviews. Use when asked to redesign a whole existing application whose behaviour is open to change, or to continue a redesign in progress.
license: MIT
---

# Redesign

Plan the replacement of an existing application in five stages, each locked by the person before the next opens.

## 1. Open the workspace

1. The workspace is a folder inside the application's repository, never inside this skill: the one the person names; else the one that already holds `STATE.md` and `reviews/`; else a new `docs/redesign/` under the repository's root. Write nothing outside it. If it holds `STATE.md`, read that and continue from its "Next" section. Otherwise create:
   - `STATE.md`: a table of the five stages with the status of each (`round 01-prd-1`; `locked (14)`, naming the decision that recorded it), then `## Waiting on` (the round the person has) and `## Next` (what a later session does first).
   - `DECISIONS.md`: the ledger, a table of `#`, `Kind` (`product`, `process` or `architecture`), `Decision` and `Source`. Number on from the highest row and never rewrite one: a change of mind is a new row ending `(replaces N)`.
   - `PARKED.md`: a table of what waits, for which stage, and where it came from.
2. In a new workspace, settle three things without asking and record each as a decision with the source `chat`: the language and tone of the documents (the application's own docs); the evidence (the checkout and its docs; a running instance only if the person offers one); what you may do to the existing application (read it; run or change nothing until the person says).

## 2. Work the stages in order

| # | Stage | Produces |
|---|---|---|
| 1 | PRD | `PRD.md`: the problem, who uses it, goals, stories, requirements, constraints, non-goals |
| 2 | Architecture and specs | `ARCHITECTURE.md`: the proposed system drawn, with the stack and each structural choice put as a question; then `specs/<area>.md`: behaviour, data, interfaces, errors, tests |
| 3 | Wireframes | `wireframes/`, drawn in the same rounds as the specs and locked with stage 2 |
| 4 | Mock | the stories made clickable with the functionality mocked, judged by using it |
| 5 | Build plan | `PLAN.md`: the order of the build and how what is deployed moves over |

- A stage is several rounds, then a lock round (section 3). It locks only when the person marks every row of its lock round `lock`. Every other answer, `as proposed` and "carry on" included, continues the same stage with its next round.
- Open a stage only when the one before is locked. What belongs to a later stage goes into `PARKED.md` and waits there.
- The redesign ends when stage 5 locks.

### Stage 1

Three rounds, then the lock round. Nothing in this stage, a recommended option included, says how the new application is built: no interface, stack or architecture.

1. What exists, before any `PRD.md`: a table with an id per row, each screen and feature with your verdict (keep, rework, merge or drop); then the questions about who it is for and what must change.
2. The stories: write them into `PRD.md` from the answers; the round links it and asks what the stories left open.
3. The requirements, added to `PRD.md` the same way, at least one serving each `must` and `should` story.

Write every story and requirement in this form, with the tier `must`, `should` or `later`:

```markdown
- **S-01** `must` As a dispatcher I want every open job on one screen.
  Done when: a job shows there within a minute of being raised.
- **R-01** Open jobs are listed newest first. *Serves S-01, S-03.*
  - Given a job is raised, when the screen next refreshes, then the job is at the top.
```

## 3. Run a round

A round is one file, `reviews/<round>.md`, written to get decisions. Round ids are `<two-digit stage>-<name>-<number>`: `01-prd-1`, `02-arch-2`, `01-lock-1`.

1. Read `DECISIONS.md` and `PARKED.md`. Show what is settled as settled; never ask it again.
2. Write the round file for a person who skims:
   - Its first line says how to answer: everything is set to your proposal, so the person replies `as proposed` or names only the ids they would change.
   - Every question has an id, two to four options of one sentence each, and your recommendation marked.
   - Documents and drawings are linked, never pasted whole.
   - It ends with what the round does not cover or nobody checked, and one "anything else" line.
3. Hand over in one short message: the path of the round file and, with the first round, each thing you settled without asking. Write the "Waiting on" and "Next" sections of `STATE.md` and end the turn. Do not start work the answers will decide.
4. When the person answers, first paste their whole message, word for word, under `## Answers` in the round file. Append the decisions to `DECISIONS.md`: each exception its own row, what was accepted as proposed in one row naming the ids, each row's source the round and the id it answers (`01-prd-1 q3`). Update the documents and `STATE.md`. Then run the stage's next round from step 1.
5. The lock round comes when the stage's documents are agreed. In place of proposals it holds what changed in each document since the person last saw it, what is unproven, and one row per document for the person to mark `lock` or `not yet`; its first line says so. When every row is marked `lock`, record the lock as a decision and in `STATE.md`.

## When not to use

- A change to one feature or one screen of an application nobody is replacing: make the change.
- The same behaviour in another language or framework: port it.
- A plan wanted in one pass, with no review: write the plan.
