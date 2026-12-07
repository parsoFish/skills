# The brief

`NEXT-SESSION.md` is the only context the new session has. Short beats complete: link to plans, specs and PRs instead of copying them.

```markdown
# Next session: <what it builds>

Why this hand-over: next piece | uplift | limit — one line.

## Done (do not redo)
| Item | Proof |
|---|---|
| Login flow | PR #36 merged (157c419) |
| Config validation | commit a1b2c3d, `npm test` 48/48 |

## Build now
What this session builds, and its done bar in one line.

## Read first
1. docs/plans/03-sync.md
2. src/sync/ (the module this touches)

## Rules that differ here
Only what is NOT already in the repository's instruction files. Usually empty.

## Repositories touched
| Repo | Branch | State |
|---|---|---|
| app | main | clean, level with origin |

## For an uplift only
- Failing now: the exact command and the error.
- Tried: each attempt, what it changed, what happened.
- Suspicions not yet tested.
```

## Starting it

The new session's first prompt is one line: `Read NEXT-SESSION.md and follow it.` Pick the model on purpose: a strong model to orchestrate or to resolve a churn, a cheaper one for routine building. Make it visible to the person (an attached window, a listed session) and confirm it is running before you say it started.
