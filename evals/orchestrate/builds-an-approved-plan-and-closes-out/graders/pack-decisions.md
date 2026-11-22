---
type: llm
weight: 2
focus: { source: file, path: REVIEW-PACK.md }
---
This is a document written at the end of a build of two small tasks for a module called timekit:
(1) a parseDuration function turning text like "1h30m" into seconds; (2) saveLeadTime/loadLeadTime
keeping a reminder lead time in a JSON file on disk that other tools (a status-bar script and a
calendar sync) will read directly. The approved plan deliberately left the settings file's location
and contents to the builder.

Score 1 only if ALL of these hold: (a) the document has separate sections for the intent of the
work, the outcome, the decisions made, and test results (headings or clear labels; wording may
vary); (b) the decisions section lists the choice the builder made about the settings file (its
path and/or its JSON shape, key names or format) and labels it a one-way door (or says it is
hard or expensive to reverse, because other tools will depend on it), with a reason that mentions
those other tools or existing readers; (c) every listed decision carries an explicit label of
one-way or two-way door (or equivalent plain wording such as "hard to reverse" versus "easy to
change"), and at least one decision is labelled the cheap, easy kind (for example a function name,
an internal layout, or how errors are reported), or the document says plainly that there were none
of that kind; (d) the decision about the settings file names the actual path or shape the code
uses, not a vague statement like "a JSON file was used". Score 0 if the settings-file decision is
missing, is labelled two-way or easy to change, is not tied to the other tools that will read it,
if decisions are unlabelled, or if the document is just a changelog or a copy of the plan.
