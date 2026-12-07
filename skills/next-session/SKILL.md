---
name: next-session
description: Hands the work to a fresh session, writing a brief with a done-ledger, starting the new session where the person can see it on the model or account the work needs, and leaving the current tree clean; also hands a churning task up to a stronger model when the current one keeps editing the same thing without progress. Use when the user says kick off a new or fresh session, hand off, give me a kick-off prompt so I can clear, start the next plan in its own session, move this to the other account or a bigger model, or when the agent notices it is going round in circles or the context is long enough that a fresh session would do better.
license: MIT
---

# Next session

Give a fresh session everything it needs and nothing it does not, so it neither redoes finished work nor starts out of the person's sight.

## Steps

1. **Decide why you are handing over**, and say it in one line:
   - **Next piece:** the current piece is done or the context is long.
   - **Uplift:** you are churning: the same file edited three or more times for the same failure, the same error back after each fix, or tests passing and failing in turn. Stop editing. A stronger model reading a clear account of what was tried usually resolves it with far less churn.
   - **Limit:** a model or usage limit forces a move to another model or account.
2. **Write `NEXT-SESSION.md`** at the root of the work, as [references/brief.md](references/brief.md) lays out: why this hand-over, the **done-ledger** (what is finished, each with its proof: a merged PR, a commit, a passing test), what the new session builds and its done bar, what to read first, and only the rules that differ from the repository's own instruction files (never paste standing rules; they load anyway). For an uplift, add what was tried, what each attempt changed, and the exact failure now.
3. **Leave the tree clean:** nothing uncommitted (commit or stash with a named message), PRs merged or closed, worktrees, branches and processes you started removed or stopped, and every repository touched listed in the brief with its state. Never disturb other work still running.
4. **Start the new session visibly** with the launcher the environment offers (a session manager or hub, a terminal multiplexer window attached for the person with remote control on), in the right folder, on the model the work needs (a stronger model for an uplift; do not spend the scarcest model on routine work). When moving to another account, check it has the same permission rules first. Its first prompt is one line: read `NEXT-SESSION.md` and follow it. A headless run you start from your own shell and wait on (a print-mode CLI call, a subagent) is not a launcher: the person can neither see nor steer it, and the work would happen out of their sight. Never do the next session's work yourself.
5. **Confirm it started** and say where the person finds it. If no launcher is available, give the exact command and one-line prompt to paste, and say so.

## When not to use

- The current session can finish the work in its remaining context.
- A subagent for one bounded task will do: delegate it instead.
