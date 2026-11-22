---
name: unattended-run
description: Sets up and carries a long piece of work the person will not watch (overnight, while they are out, walk-away) so that it neither stalls on a prompt nor stops short, and never claims done without checking from the person's side, ending with one report of what is verified, what is not and what the person still owes. Use when the user says work to completion, make the decisions yourself, I don't want to be involved, run this overnight, so I can go to bed, return to something I can review, or asks whether a long run is still going.
license: MIT
---

# Unattended run

Carry a run the person will not watch to a state they can pick up in one read, without it waiting on them mid-run unless only they can supply the next thing.

Three things are fixed; how you split, build, review and verify the work is your judgement.

## Steps

1. **Say the done bar back** in one line, using the person's own word for it ("ready" and "empty" are different bars), with the stop conditions: credentials, money, an irreversible step, or a design choice nobody has seen. If the work holds such a design choice, show it once and get a yes before going quiet; autonomy granted before any design has been seen is the run most often redone.
2. **Preflight what would stall you**, before starting anything long:
   - every tool a worker will call runs without a prompt (shell forms, web search and fetch, git read commands). Fix gaps by allowing what the work needs, not by adding rules around it;
   - the workspace is trusted, and the account and model have headroom for the run;
   - long work runs detached from this turn, so a closed view or a restarted host does not kill it;
   - nothing you start touches state other running work depends on (global git config, ports, locks, another session's checkout).
   Name anything you could not fix in the first line of the status file.
3. **Write `RUN-STATUS.md`** at the root of the work and keep it current at every step: the done bar, what is running, what finished last, what is next, how to restart, and the cost so far. It is what you read after a restart and what the person reads when they ask how it is going. Keep it out of temporary folders a reboot wipes.
4. **Watch background work with something that wakes you** (a monitor, a completion notice). Never end a turn "waiting", and never poll in chat on a timer; it starves the work.
5. **Commit or push at each checkpoint**, so a lost host loses minutes, not the night.
6. **Verify from the person's side before calling anything done:** load the page the way they will (their device, their network), run the command they will run. Where you could not, write down exactly what was not observed.
7. **Close with one report**, in `RUN-STATUS.md` and as your last message, under four headings: **Done and verified**, **Done, not verified (and why)**, **Owed by you** (a runsheet if more than one step), **Cost** (from the tool's own figures, never an estimate).

## When not to use

- The person is at the keyboard and wants to steer each step: just do the work.
- A single short task with nothing to run in the background.
- The work is mainly a design conversation; settle the design first, then use this for the build.

[references/failure-modes.md](references/failure-modes.md) lists the failures each step answers, for judging edge cases.
