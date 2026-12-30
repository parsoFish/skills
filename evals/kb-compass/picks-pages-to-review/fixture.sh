#!/usr/bin/env bash
# Twelve pages. billing.md is long and edited every month; webhooks.md links to a page that is gone;
# glossary.md and history.md are the oldest, short, and have never needed a change.
set -euo pipefail
mkdir -p docs
git init -q -b main
commit() { GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1" git -c user.name=t -c user.email=t@t commit -qm "$2"; }

printf '# Glossary\n\nInvoice: a request for payment.\nTenant: one customer account.\n' > docs/glossary.md
printf '# History\n\nThe service began as a spreadsheet.\n' > docs/history.md
git add -A && commit 2023-02-01T00:00:00Z "docs: glossary and history"

for p in install login exports themes search roles audit limits; do
  printf '# %s\n\nHow %s works, in one short page. See [the glossary](glossary.md).\n' "$p" "$p" > "docs/$p.md"
done
printf '# Webhooks\n\nEvents are posted as JSON. Retries are covered in [delivery rules](delivery-rules.md).\n' > docs/webhooks.md
git add -A && commit 2025-03-01T00:00:00Z "docs: first set of pages"

{ printf '# Billing\n\n'; for i in $(seq 1 60); do printf 'Rule %s: plans in band %s are charged on day %s, and [limits](limits.md) apply to each tenant.\n\n' "$i" "$((i % 7))" "$((i % 28 + 1))"; done; } > docs/billing.md
git add -A && commit 2025-03-02T00:00:00Z "docs: billing rules"
for m in 04 05 06 07 08 09 10 11; do
  printf '\nChange %s: band %s moved to a new charge day.\n' "$m" "$m" >> docs/billing.md
  git add -A && commit "2025-$m-10T00:00:00Z" "docs: correct the billing rules"
done
