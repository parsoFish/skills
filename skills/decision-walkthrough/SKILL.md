---
name: decision-walkthrough
description: Walks the person through open decisions with the context, options, evidence and a recommendation beside each, so they can answer in their own words, either live in the conversation or on a standalone local HTML page they answer in their own time, and records every ruling in a numbered rulings file. Use when the user says interview me, walk me through the decisions, run me through where we are, I want to give my own answers, make me a page where each question is asked, or replies with a list of rulings to act on.
license: MIT
---

# Decision walkthrough

Help the person think through each open decision and answer freely, then write down what they decided and act on it.

## Steps

1. **Read what is already settled** (`RULINGS.md`, decision logs, the conversation) and never ask a settled thing again. Create `RULINGS.md` at the root of the work if it is missing, carrying in what was already decided, so there is one record.
2. **Group the open decisions by area.** For each decision prepare: what it is about, the realistic directions and what each leads to, the evidence (a number, a picture, a quote), and your recommendation. Ask at the level of intent; settle mechanics yourself.
3. **Pick the mode:**
   - **Live:** one area at a time in prose. Take the person's one reply for the area, then ask only what is left in one batch, then move to the next area without asking for a go. Use a pick-one tool only to lock a decision already discussed, and never send several questions through a tool that returns only the first answer.
   - **Page:** when the person asks for a page or will answer later, build one standalone `decisions.html` beside `RULINGS.md` as [references/page.md](references/page.md) lays out: every question with its context and a free-text box, optional one-press answers, answers saved as they are typed, and a button that exports them to a file. Open it headless and check it renders with no console errors, then give the person its path.
4. **Write every ruling to `RULINGS.md` as it is made**, numbered (`R1`, `R2`, ...): the question, the ruling in the person's words, and the follow-up it implies. Replies in the form `R3: do | skip | discuss` are rulings too. Nothing may depend on chat history, a running server or browser storage alone.
5. **Act on the rulings**, or relay them to the session doing the work, and say which ones still need discussion.

## When not to use

- One quick yes/no: ask it.
- The person asked you to decide: decide, and record the decision.
