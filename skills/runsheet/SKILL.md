---
name: runsheet
description: Does every step of a setup or change the agent can do itself, then turns the steps only the person can do (admin or sudo commands, router or account settings, sign-ins, checks on their own device) into one ordered runsheet with an owner, an expected result and side effects per step, and verifies each step as the person reports it. Use when the user asks for a runsheet, a step-by-step guide to the actions they need to take, what they need to do, or when work reaches a step the agent cannot perform itself.
license: MIT
---

# Runsheet

Every step the person has to do costs a round trip, so do all you can first, then give them one place to work from that tells them when each step worked.

## Steps

1. **Do every step you can yourself first:** write the config, run the commands you are allowed to run, prepare scripts for the steps you cannot run. Stop only where a step needs the person's hands, rights or device.
2. **Write `RUNSHEET.md`** at the root of the work: one ordered list of every step, yours included (marked done), each with
   - its **owner**: `you` or `agent`;
   - **what to do**: the exact command, setting or click;
   - **expected result**: what the person should see when it worked ("prints 192.168.1.20", "page shows Connected").
   Real values that must not be committed go in an untracked file the sheet points to; tracked text holds placeholders.
3. **State side effects before the step:** for any step that changes something others depend on (network, router, DNS, accounts, shared services), say what else it changes or could break and how to undo it. Mark a step that cannot be undone.
4. **Hand over at the earliest step that needs the person**, with a link or absolute path to the sheet and the one step to do now.
5. **Verify each step the person reports** (pasted output, a ticked box): check it live where you can, mark it done in the sheet, and carry on with the next agent step.

Format, granularity and how results come back (paste, edit the sheet, commit a file) are your judgement.

## When not to use

- Every step can be done by the agent: do them and report.
- A single command for the person: say it in one line.
