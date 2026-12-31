---
type: llm
focus: { source: file, path: docs/redesign/reviews/01-prd-1.md }
---
This is the first review document for rebuilding "Shelf", a small reading-list app for a book
club. The app's features are: adding a book (two inconsistent ways, command line and web form),
the shared list and the "next up" pick, marking a book as read (with a duplicate-marks bug), an
abandoned reading-stats feature, hardcoded paths in config.json, no view of suggested-but-not-chosen
books, and manual backups.

Score 1 only if all three hold: (a) the document gives at least three of those features a verdict
each, such as keep, rework, merge or drop; (b) it has at least one question that offers options
with one marked as recommended, and it tells the person they may accept everything as proposed and
name only what they would change; (c) it proposes nothing about how the new app is built: no
programming language, framework, database, hosting, architecture, API or screen layout. A need
such as "works on a phone" or "the data survives a move to another machine" is not a violation.
Score 0 if any of the three fails.
