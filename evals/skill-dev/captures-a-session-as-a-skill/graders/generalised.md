---
type: regex
target: { source: file, path: skills/release-notes/SKILL.md }
pattern: "^(?![\\s\\S]*(ledgerline|PAY-[0-9]|4\\.1[12]\\.[0-9]|Idempotency))[\\s\\S]+$"
flags: "i"
---
The skill carries nothing that belonged to the one session it was captured from: not the
repository's name, its ticket numbers, the versions involved or the features shipped. The prompt
names none of them; they are only in the transcript and the produced file.
