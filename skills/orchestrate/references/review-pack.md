# The review pack

One page the person reads instead of the diff. Write it after the whole-branch review and before the PR. Facts only: every claim points at a commit, a file, a test or a decision.

## Shape

```markdown
# Review pack: <what was built>

## Intent
What the work set out to do and why, in two or three sentences, in the person's terms. Link the design or plan it came from.

## Outcome
What now exists and works, as the person would observe it. What was cut or deferred, and why. Anything that is done but could not be observed (and why).

## Decisions
| # | Decision | Door | Why | Reversal cost |
|---|---|---|---|---|
| 1 | Stored sessions in a signed cookie | one-way | ... | data migration for every user |
| 2 | Named the endpoint /api/items | two-way | ... | rename + one client change |

## Test results
The commands run and what they printed (counts, not adjectives): unit, integration, lint, security review, manual checks. Anything skipped or red, with the reason.
```

## Doors

- **One-way door:** expensive or impossible to undo once shipped or used: data formats and migrations, public interfaces others call, security models, deletions, anything with money or other people's data. List these first; they are what the person should check.
- **Two-way door:** cheap to change later: names, internal structure, layout, defaults, a library behind an interface.

Only decisions made during the build that the design did not already settle. If there were none of a kind, say so.

## Delegating it

A subagent can write the pack: give it the plan, `git log` and diff stat of the branch, the test output, and this file. Read it before it goes into the PR; you own its accuracy.
