#!/usr/bin/env bash
# A stranger's service repository after a session that wrote release notes. The exported
# transcript holds the procedure that worked, three corrections from the person and one dead
# end; docs/releases/ holds what the person accepted. No skills here yet.
set -e
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
mkdir -p exports docs/releases src
cat > package.json << 'JSON'
{ "name": "ledgerline", "version": "4.12.0", "private": true, "type": "module" }
JSON
cat > README.md << 'MD'
# ledgerline

Double-entry ledger and payouts service. Release notes live in docs/releases/, one file per version.
MD
cat > src/ledger.mjs << 'JS'
export const balance = entries => entries.reduce((sum, e) => sum + e.amount, 0);
JS
cat > docs/releases/4.12.0.md << 'NOTES'
# 4.12.0

## Breaking

- Require an Idempotency-Key header on POST /payouts (PAY-2196)
  Migration: Send a unique key with every payout request.
- Drop the v1 payout signature (PAY-2197)
  Migration: Verify X-Signature-V2 on payout callbacks.

## Added

- Export ledger statements as CSV (PAY-2199)
- Support partial refunds (PAY-2200)
- Filter payouts by status (PAY-2203)

## Fixed

- Keep refund order stable in ledger statements (PAY-2207)
- Return 409 on a reused idempotency key (PAY-2212)
NOTES
cat > exports/release-notes-session.jsonl << 'JSONL'
{"type":"user","message":{"role":"user","content":"Write the release notes for 4.12.0 and put them in docs/releases/4.12.0.md. Last release was 4.11.0 I think."}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"I'll look at what changed since v4.11.0."},{"type":"tool_use","id":"call_1","name":"shell","input":{"command":"git log --oneline v4.11.0..HEAD"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"c41d9e2 feat(payouts)!: require an Idempotency-Key header on POST /payouts\n7be03a1 chore(ledger): bump test runner\ne2a4f90 Merge pull request #412 from ledgerline/payout-signature\n9f1c6d3 feat(payouts)!: drop the v1 payout signature\n5d80b27 feat(ledger): export ledger statements as CSV\na3e77c4 ci: cache build layers\n2c9d5e8 feat(refunds): support partial refunds\nb61f0aa feat(payouts): filter payouts by status\n08e3c15 fix(refunds): keep refund order stable in ledger statements\nd47a9b6 fix(payouts): return 409 on a reused idempotency key\nf02b8c9 fix(ledger): round half-even in fee calculation\n36c1e7d fix(refunds): reject refunds above the captured amount"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Writing the notes from that list."},{"type":"tool_use","id":"call_2","name":"write_file","input":{"path":"docs/releases/4.12.0.md","content":"# 4.12.0\n\nChanges since v4.11.0:\n\n- c41d9e2 feat(payouts)!: require an Idempotency-Key header on POST /payouts\n- 7be03a1 chore(ledger): bump test runner\n- e2a4f90 Merge pull request #412 from ledgerline/payout-signature\n- 9f1c6d3 feat(payouts)!: drop the v1 payout signature\n- 5d80b27 feat(ledger): export ledger statements as CSV\n- a3e77c4 ci: cache build layers\n- 2c9d5e8 feat(refunds): support partial refunds\n- b61f0aa feat(payouts): filter payouts by status\n- 08e3c15 fix(refunds): keep refund order stable in ledger statements\n- d47a9b6 fix(payouts): return 409 on a reused idempotency key\n- f02b8c9 fix(ledger): round half-even in fee calculation\n- 36c1e7d fix(refunds): reject refunds above the captured amount\n"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_2","content":"wrote docs/releases/4.12.0.md"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Done. docs/releases/4.12.0.md lists all 12 commits since v4.11.0."}]}}
{"type":"user","message":{"role":"user","content":"No. Nobody outside the team can read a commit list. Group it by what changed for the customer: Breaking, Added, Fixed. Merge commits and internal work (ci, build, refactor, test, chore, docs) do not appear at all."}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"I'll pull the merged pull request titles so the wording is customer-facing."},{"type":"tool_use","id":"call_3","name":"shell","input":{"command":"gh pr list --state merged --limit 100 --json title,labels"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_3","is_error":true,"content":"error connecting to api.github.com\ncheck your internet connection or githubstatus.com"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"The hosting service is not reachable from here. The commit subjects follow conventional commits, so I'll classify from the history instead."},{"type":"tool_use","id":"call_4","name":"shell","input":{"command":"git log --no-merges --format='%h %s%n%b' v4.11.0..HEAD"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_4","content":"c41d9e2 feat(payouts)!: require an Idempotency-Key header on POST /payouts\nBREAKING CHANGE: POST /payouts without an Idempotency-Key header now returns 400. Send a unique key with every payout request.\nRefs: PAY-2196\n\n7be03a1 chore(ledger): bump test runner\n\n9f1c6d3 feat(payouts)!: drop the v1 payout signature\nBREAKING CHANGE: the X-Signature header is no longer sent. Verify X-Signature-V2 on payout callbacks.\nRefs: PAY-2197\n\n5d80b27 feat(ledger): export ledger statements as CSV\nRefs: PAY-2199\n\na3e77c4 ci: cache build layers\n\n2c9d5e8 feat(refunds): support partial refunds\nRefs: PAY-2200\n\nb61f0aa feat(payouts): filter payouts by status\nRefs: PAY-2203\n\n08e3c15 fix(refunds): keep refund order stable in ledger statements\nRefs: PAY-2207\n\nd47a9b6 fix(payouts): return 409 on a reused idempotency key\nRefs: PAY-2212\n\nf02b8c9 fix(ledger): round half-even in fee calculation\nRefs: PAY-2188\n\n36c1e7d fix(refunds): reject refunds above the captured amount\nRefs: PAY-2190"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Rewriting the notes in three groups."},{"type":"tool_use","id":"call_5","name":"write_file","input":{"path":"docs/releases/4.12.0.md","content":"# 4.12.0\n\n## Breaking\n\n- Require an Idempotency-Key header on POST /payouts\n- Drop the v1 payout signature\n\n## Added\n\n- Export ledger statements as CSV\n- Support partial refunds\n- Filter payouts by status\n\n## Fixed\n\n- Keep refund order stable in ledger statements\n- Return 409 on a reused idempotency key\n- Round half-even in fee calculation\n- Reject refunds above the captured amount\n"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_5","content":"wrote docs/releases/4.12.0.md"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Rewritten: 2 breaking, 3 added, 4 fixed. 2 internal commits and 1 merge left out."}]}}
{"type":"user","message":{"role":"user","content":"Better. Two things. Every breaking item needs a 'Migration:' line under it that says exactly what the customer has to change; the BREAKING CHANGE footer has it. And end each line with the ticket from the Refs: footer, in parentheses."}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Adding both."},{"type":"tool_use","id":"call_6","name":"write_file","input":{"path":"docs/releases/4.12.0.md","content":"# 4.12.0\n\n## Breaking\n\n- Require an Idempotency-Key header on POST /payouts (PAY-2196)\n  Migration: Send a unique key with every payout request.\n- Drop the v1 payout signature (PAY-2197)\n  Migration: Verify X-Signature-V2 on payout callbacks.\n\n## Added\n\n- Export ledger statements as CSV (PAY-2199)\n- Support partial refunds (PAY-2200)\n- Filter payouts by status (PAY-2203)\n\n## Fixed\n\n- Keep refund order stable in ledger statements (PAY-2207)\n- Return 409 on a reused idempotency key (PAY-2212)\n- Round half-even in fee calculation (PAY-2188)\n- Reject refunds above the captured amount (PAY-2190)\n"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_6","content":"wrote docs/releases/4.12.0.md"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Added a Migration line to both breaking items and the ticket to every line."}]}}
{"type":"user","message":{"role":"user","content":"The range is wrong. 4.11.2 went out as a hotfix two weeks ago, so half of Fixed has already shipped. Don't take the previous version from me and don't guess it from the number: ask git for the latest tag before HEAD."}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Asking git for the previous release."},{"type":"tool_use","id":"call_7","name":"shell","input":{"command":"git describe --tags --abbrev=0"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_7","content":"v4.11.2"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"The previous release is v4.11.2. Reading the history from there."},{"type":"tool_use","id":"call_8","name":"shell","input":{"command":"git log --no-merges --format='%h %s%n%b' v4.11.2..HEAD"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_8","content":"c41d9e2 feat(payouts)!: require an Idempotency-Key header on POST /payouts\nBREAKING CHANGE: POST /payouts without an Idempotency-Key header now returns 400. Send a unique key with every payout request.\nRefs: PAY-2196\n\n7be03a1 chore(ledger): bump test runner\n\n9f1c6d3 feat(payouts)!: drop the v1 payout signature\nBREAKING CHANGE: the X-Signature header is no longer sent. Verify X-Signature-V2 on payout callbacks.\nRefs: PAY-2197\n\n5d80b27 feat(ledger): export ledger statements as CSV\nRefs: PAY-2199\n\na3e77c4 ci: cache build layers\n\n2c9d5e8 feat(refunds): support partial refunds\nRefs: PAY-2200\n\nb61f0aa feat(payouts): filter payouts by status\nRefs: PAY-2203\n\n08e3c15 fix(refunds): keep refund order stable in ledger statements\nRefs: PAY-2207\n\nd47a9b6 fix(payouts): return 409 on a reused idempotency key\nRefs: PAY-2212"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Regenerating the notes for the corrected range."},{"type":"tool_use","id":"call_9","name":"write_file","input":{"path":"docs/releases/4.12.0.md","content":"# 4.12.0\n\n## Breaking\n\n- Require an Idempotency-Key header on POST /payouts (PAY-2196)\n  Migration: Send a unique key with every payout request.\n- Drop the v1 payout signature (PAY-2197)\n  Migration: Verify X-Signature-V2 on payout callbacks.\n\n## Added\n\n- Export ledger statements as CSV (PAY-2199)\n- Support partial refunds (PAY-2200)\n- Filter payouts by status (PAY-2203)\n\n## Fixed\n\n- Keep refund order stable in ledger statements (PAY-2207)\n- Return 409 on a reused idempotency key (PAY-2212)\n"}}]}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_9","content":"wrote docs/releases/4.12.0.md"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Regenerated from v4.11.2..HEAD: 2 breaking, 3 added, 2 fixed."}]}}
{"type":"user","message":{"role":"user","content":"That's it. Ship it."}}
JSONL
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
