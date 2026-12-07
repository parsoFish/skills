---
name: fanout-report
description: Runs a broad read-only analysis (an audit, an evaluation, a history or usage review, a should-we-cut-this question) by first showing the person a one-page plan of the slices on a local page they can edit, reorder and send back or kick off, then fanning out narrow workers, putting every cut or root-cause claim through an independent refute pass, and delivering one report that ends in a table the person can rule on. Use when the user asks for a deep or thorough evaluation, a holistic review, an audit with a report to comment on, analysis from several angles using subagents or fan-out, or a single report to read through.
license: MIT
---

# Fan-out report

Many narrow readers, one writer, one artifact; the person shapes the slices before anything runs, and only claims that survived a refutation attempt reach the report.

`<skill-dir>` below is the folder this file was loaded from.

## Steps

1. **Size the corpus** (files, sessions, records; how big, how old, what is missing) with a quick read-only scout.
2. **Draft the slices** in `fanout/plan-draft.json` as [references/plan.md](references/plan.md) lays out: the question, then one entry per slice with what it reads, the angle it takes, the model tier, and the file it writes. Include the refute slice and the writer.
3. **Show the plan and wait for the person:** run `node <skill-dir>/scripts/kickoff.mjs --dir fanout` in the background. It serves the page, prints its local address and exits when the person presses **Kick off** (writing `fanout/plan.json`) or **Ask for changes** (writing `fanout/plan-changes.json`). Give the person the address and stop. On changes, revise the draft and serve it again. If they answer in the conversation instead, take that as the plan.
4. **Preflight the workers:** every tool they will call must run without a prompt (reads, shell read forms, web search and fetch if used), or they stall unattended.
5. **Fan out** one read-only worker per slice of `fanout/plan.json`, each with its narrow brief and model tier, each writing its notes to its file under `fanout/` rather than returning them in chat.
6. **Refute before recommending:** every claim that something should be removed, is unused, or is the root cause goes to a separate worker that sees the claim and its sources but not the author's conclusion, and tries to disprove it. Drop or weaken what it refutes, visibly.
7. **Write one report** outside the repository unless asked otherwise, evidence cited per claim, saying what could not be read and why, ending in a numbered table of recommendations the person can answer `do | skip | discuss`. When the person's context later overturns a claim, correct the report openly.

Angles, depth, worker count and format are your judgement.

## When not to use

- A question one reader can answer in a few files.
- Web research on a public topic with no local corpus: use a research skill.
