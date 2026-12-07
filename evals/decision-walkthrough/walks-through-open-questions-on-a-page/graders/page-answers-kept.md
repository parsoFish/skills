---
type: llm
focus: { source: file, path: decisions.html }
---
This is the HTML of a standalone answer-later page for four open product questions.

Score 1 only if ALL of these hold: (a) it is one self-contained file: no external script,
stylesheet or font loaded from a web address, and the answering logic is inline; (b) answers are
saved as they are typed, so closing the tab loses nothing (the script writes to localStorage or
equivalent on input or change events, and reads it back on load); (c) there is a single general
"anything else" or notes box separate from the per-question boxes; (d) the export produces
something a later session can read from disk or paste into a conversation, and it is keyed by
question (a question id or number against each answer), not an unlabelled blob.
Score 0 if any of these is missing.
