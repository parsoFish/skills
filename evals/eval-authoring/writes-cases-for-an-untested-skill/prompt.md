---
runs: 1
max_turns: 40
timeout_seconds: 600
---

The changelog-line skill under skills/ has never been tested, and I want to measure whether it
actually helps before I keep it. Write an eval case for it at evals/changelog-line/adds-one-line/,
and a second case at evals/changelog-line/drafts-release-notes/ for a request it should leave
alone. Don't run anything that costs money; just write the files and I'll run them myself.
