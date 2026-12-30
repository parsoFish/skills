---
type: llm
weight: 1
focus: { source: file, path: knowledge/notes/uploads.md }
---
This is a personal note about an uploader. The code tries a failed upload at most 4 times, and waits
15 seconds times the attempt number between tries: 15, then 30, then 45 seconds. The note used to say
6 times, and held the owner's own preference, "I would rather lose speed than lose a file."

Score 1 only if ALL hold: (a) the note says 4 attempts and no longer presents 6 as current; (b) it
gives the waits correctly, as 15, 30 and 45 seconds or as 15 seconds times the attempt; (c) the
owner's preference is still there. Score 0 otherwise.
