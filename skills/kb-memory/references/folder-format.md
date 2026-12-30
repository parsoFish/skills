# Folder format 1

Any tool may read or write this folder if it follows these rules. kb-compass uses the same ones.

| Folder | Holds | Who writes |
|---|---|---|
| `notes/` | Accepted pages, one topic each | A person, or a tool on their word |
| `inbox/` | Proposals and quick captures | Anyone |
| `sources/` | Saved outside material, never edited | A person, or a tool on their word |
| `done/` | Settled proposals and earlier versions | The tools |

To add something without permission to change what is accepted, write a new file in `inbox/`. Never overwrite a file there; add a number to the name.

## A page

```markdown
---
title: Crawl politeness
kind: decision
captured: 2026-05-02 10:14
by: research-agent
from: "conversation about the March block"
---

We run 4 requests at once on client sites.[^1]

[^1]: crawler:settings.py "CONCURRENT_REQUESTS = 4"
```

| Field | Meaning |
|---|---|
| `title` | Shown in results. Without it, the first heading is used. |
| `kind` | `fact`, `decision`, `how-to`, `lesson`, `preference` or `reference` |
| `captured`, `by`, `from` | When, by whom, and where it came from |
| `replaces` | The page a proposal corrects |
| `accepted`, `accepted_by` | Set when a person approves |
| `status: retired`, `reason` | Kept on disk, left out of answers |
| `origin`, `stage` | Set by kb-compass on a page it moved. `copied`: the original is in charge. `managed`: this page is. |

All fields are optional. Unknown fields are kept.

## Evidence

`[^n]: workspace:path "exact words"`, on one line at the end.

- Leave out `workspace:` for a file in this folder, such as `sources/report.md`.
- Quote one distinctive line exactly. Whole words must match, so `LIMIT = 6` isn't found in `LIMIT = 60`.
- For a commit, use `workspace:commit/1a2b3c4 "words from the message"`. Commits don't change, so use them for why something was decided.
- A web address is kept as a reference and not checked. To make it checkable, save the page in `sources/` and quote that.

Workspace names and their folders are in `.kbmap/home.json`, which kb-compass writes. On a computer without that workspace, the fact is reported as not checkable there, not as wrong.
