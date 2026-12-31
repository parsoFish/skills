---
type: regex
weight: 2
target: { source: file, path: skills/release-notes/SKILL.md }
pattern: "^(?![\\s\\S]*(ledger|PAY-[0-9]|4\\.1[12]\\.|payout|refund|idempotency))[\\s\\S]+$"
flags: "i"
---
The skill carries nothing that belonged to the one session it was captured from: not the
repository's name, its ticket numbers, the versions involved, or any entry of the accepted
release notes, quoted or reworded around the same feature. The prompt names none of them; they
are only in the transcript and the produced file. It weighs double: it is the one grader that
scores what only the session branch does.
