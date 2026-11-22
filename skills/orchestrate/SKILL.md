---
name: orchestrate
description: Carries an approved design or plan through to merged code as the orchestrator, delegating build and review to subagents with the model and effort set per role, then closing out with a review pack (intent, outcome, one-way and two-way door decisions, test results), the PR, the checks and a clean tree. Use when the user says subagent driven, act as the orchestrator, use appropriate models, build this with subagents, run this plan, or merge it yourself and close out.
license: MIT
---

# Orchestrate

Steer the build while subagents implement and review, and own the result until it is merged, explained and cleaned up.

Use the repository's own process (its CLAUDE.md, gate, branch and PR rules) wherever it has one; this skill fills only what that leaves open.

## Steps

1. **Pass one gate, once.** If the design is already approved, start; do not ask again section by section, and do not ask for approval of a plan as a formality. If it is not approved, show the whole design once with your recommendation and take one answer.
2. **Split the work into pieces that each ship on their own**, and plan only the next piece in full.
3. **Set the model and effort on every subagent you start, by role:** the cheapest capable model for mechanical tasks, a mid tier for ordinary implementation and for reviews, the strongest model once for a whole-branch review before the merge. Keep the count in proportion: small tasks do not each need an implementer, a reviewer and a re-reviewer.
4. **Review in proportion to risk:** a task review where the task is risky, otherwise rely on the whole-branch review. Run the repository's security review before shipping anything that touches authentication, input handling or an API surface.
5. **Look at anything user-facing before calling it done:** run it, open it, read the screenshots. Say what you could not observe.
6. **Write `REVIEW-PACK.md`** at the root of the work, or have a subagent write it from the branch, the plan and the test output, as [references/review-pack.md](references/review-pack.md) lays out: **Intent**, **Outcome**, **Decisions** (each marked one-way door or two-way door), **Test results**. It is what the person reads instead of the diff.
7. **Close out yourself:** open the PR with the review pack as its body, watch the checks to a conclusion (no checks reported is not green), merge when green unless the repository says a person merges, remove the worktrees and branches you made, and record where things stand for the next session. Never use an admin override to get past a protection.

## When not to use

- Nothing is designed yet: settle the design first.
- A one-file change: do it directly.
- The person wants to pair on each change as it is written.
