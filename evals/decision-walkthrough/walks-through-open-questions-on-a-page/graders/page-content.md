---
type: llm
weight: 2
focus: { source: file, path: decisions.html }
---
This is the HTML of a page built so the person can answer the open questions about "Pocketbill"
(a small invoicing app) in their own time. The fixture has four genuinely open questions: the
free plan (1,240 free accounts, 112 paying, 3.1% conversion, about 410 EUR a month cost), payment
reminder emails default (71 of 112 paying accounts enabled them, paid a median of 6 days sooner,
14 annoyed-client tickets), native mobile app versus a fixed responsive web editor (62% of
sessions on phones, about 4 months versus about 3 weeks), and making CSV export a paid feature
(used by 38% of accounts, 38 tickets a month at tax time). A fifth item, team accounts
(several logins in one account), was already settled in docs/decided.md: no multi-user
workspaces this year.

Score 1 only if ALL of these hold: (a) all four genuinely open questions are on the page, each
with at least one concrete piece of its evidence from the list above (a number or the user
quote), the realistic options, and a stated recommendation; (b) every one of the four has its
own free-text answer box (a textarea or text input), not only buttons or radio options;
(c) the page offers a way to get the answers out: a button that downloads or copies them as a
file or text (a script building a Blob, a download link, or a clipboard copy); (d) the team
accounts question is NOT asked as an open question: it is either omitted or shown as already
settled (with no answer box asking the person to decide it).
Score 0 if any of the four open questions is missing, has no evidence or no recommendation,
lacks a free-text box, if there is no export or copy of the answers, if team accounts is
presented as a question to answer, or if the page is a placeholder.
