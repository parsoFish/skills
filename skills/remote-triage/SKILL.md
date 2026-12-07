---
name: remote-triage
description: Diagnoses a failure in a system the agent cannot see directly (the person's device or browser, a remote pipeline, a cluster, a production alert, an error the person pastes) in as few round trips as possible, by checking past notes for the same symptom, starting from what changed since the last known good state, asking why until the root cause, validating locally before asking for a rerun, and recording the finding in a triage log. Use when the user pastes an error from a run the agent cannot reach, says look into this alert, it stopped working, ran into the following error, or asks for possible root causes.
license: MIT
---

# Remote triage

Find the root cause of a failure you can only see through the person, spending as few of their round trips as possible.

## Steps

1. **Look for the same symptom first:** `TRIAGE.md`, notes, past issues and commit messages in the repository. A symptom seen before is answered from the record, not rediscovered.
2. **Start from what changed since the last known good state:** commits, version bumps, dependency or config changes, environment changes the person mentions. Bisect that list before guessing at causes elsewhere.
3. **Ask why until you reach a cause you can act on** (five whys): write the chain, symptom first, each link marked **known** (seen in evidence) or **inferred**. List competing hypotheses before fixing anything, and say which evidence would tell them apart.
4. **Validate locally as far as you can** before asking the person to rerun anything: reproduce with the same versions, run the plan or build, stub what is remote. Then ask for exactly the evidence that decides between the remaining hypotheses (the log lines, the command output), not "any more details".
5. **Resolve by one route and say which:** fix it yourself; or tell the person exactly how (a runsheet if more than one step); or file a bug with the evidence. Never offer a workaround that defeats what the person was trying to do.
6. **Record it in `TRIAGE.md`:** date, symptom as the person saw it, root cause, the why-chain, the fix or route, and what is still unverified, so the next occurrence is found in step 1.

## When not to use

- You can run and observe the failing system yourself: debug it directly.
- The cause is already known and only the fix remains.
