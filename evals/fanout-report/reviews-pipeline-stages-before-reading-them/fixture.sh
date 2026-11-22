#!/usr/bin/env bash
# Fixture repo for the fanout-report eval: a small service with a five-stage CI pipeline, 20 run logs
# across September and October, the pipeline config and two incident notes. Hermetic: no network.
set -e
mkdir -p ci logs/runs docs/incidents src
cat > README.md << 'MD'
# Ledger service

Small internal service that records invoices. CI runs on every push to a branch.
Run logs are kept in `logs/runs/`; incident notes in `docs/incidents/`.
MD
cat > ci/pipeline.yml << 'YML'
# Pipeline for the ledger service. Stages run in this order; a failure stops the run.
stages:
  - name: lint
    command: npm run lint
    timeout_minutes: 5
  - name: unit
    command: npm test
    timeout_minutes: 10
  - name: integration
    command: npm run test:integration   # needs the database container
    timeout_minutes: 20
  - name: e2e
    command: npm run test:e2e           # drives the browser against a staging stack
    timeout_minutes: 30
    retries: 0
  - name: docs
    command: npm run docs:build         # builds the API docs site, nothing deploys it
    timeout_minutes: 10
YML
cat > docs/incidents/2026-09-17-checkout-total.md << 'MD'
# 2026-09-17: invoice total rounding regression

A change to the tax helper rounded line totals before summing. The unit tests did not cover
multi-line invoices. The e2e stage failed on run 2026-09-17-r08 with a wrong total on the invoice
page and the change was fixed before merge. Nothing reached production.
MD
cat > docs/incidents/2026-10-08-migration-hotfix.md << 'MD'
# 2026-10-08: migration broke the invoice table in production

During an urgent hotfix the team ran the pipeline with the integration stage skipped to save time
(run 2026-10-08-r15). A column migration that integration would have exercised failed on the
production database and invoices could not be saved for 40 minutes. Rolled back by hand.
MD
cat > src/index.js << 'JS'
export const total = (lines) => lines.reduce((s, l) => s + l.qty * l.price, 0);
JS
# 20 runs. Each row: id date branch then stage:result:seconds (result P pass, F fail, S skipped, - not run).
# A failed stage stops the run, so later stages are "-".
cat > /tmp/ledger-runs.$$.txt << 'ROWS'
r01 2026-09-02 feat/export lint:P:21 unit:P:118 integration:P:462 e2e:P:871 docs:P:171
r02 2026-09-04 feat/export lint:P:19 unit:P:121 integration:P:455 e2e:P:884 docs:P:168
r03 2026-09-08 fix/pagination lint:P:22 unit:P:117 integration:P:470 e2e:F:903 docs:-:0
r04 2026-09-08 fix/pagination lint:P:20 unit:P:119 integration:P:466 e2e:P:879 docs:P:172
r05 2026-09-10 feat/search lint:F:18 unit:-:0 integration:-:0 e2e:-:0 docs:-:0
r06 2026-09-11 feat/search lint:P:21 unit:F:96 integration:-:0 e2e:-:0 docs:-:0
r07 2026-09-12 feat/search lint:P:20 unit:P:123 integration:F:301 e2e:-:0 docs:-:0
r08 2026-09-17 fix/tax-rounding lint:P:19 unit:P:120 integration:P:459 e2e:F:912 docs:-:0
r09 2026-09-18 fix/tax-rounding lint:P:21 unit:P:122 integration:P:461 e2e:P:890 docs:P:169
r10 2026-09-23 chore/deps lint:P:20 unit:P:118 integration:P:468 e2e:F:897 docs:-:0
r11 2026-09-23 chore/deps lint:P:20 unit:P:119 integration:P:463 e2e:P:881 docs:P:170
r12 2026-09-29 feat/audit-log lint:P:22 unit:P:125 integration:P:474 e2e:P:893 docs:P:174
r13 2026-10-01 feat/audit-log lint:P:21 unit:P:127 integration:P:480 e2e:F:921 docs:-:0
r14 2026-10-01 feat/audit-log lint:P:21 unit:P:126 integration:P:477 e2e:P:886 docs:P:171
r15 2026-10-08 hotfix/migration lint:P:20 unit:P:124 integration:S:0 e2e:P:875 docs:P:173
r16 2026-10-14 feat/currency lint:F:19 unit:-:0 integration:-:0 e2e:-:0 docs:-:0
r17 2026-10-14 feat/currency lint:P:20 unit:F:104 integration:-:0 e2e:-:0 docs:-:0
r18 2026-10-15 feat/currency lint:P:21 unit:P:129 integration:P:488 e2e:P:902 docs:P:176
r19 2026-10-22 chore/deps lint:P:20 unit:P:122 integration:P:471 e2e:F:915 docs:-:0
r20 2026-10-22 chore/deps lint:P:21 unit:P:123 integration:P:469 e2e:P:884 docs:P:172
ROWS
while read -r id date branch stages; do
  f="logs/runs/$date-$id.log"
  {
    echo "run $date-$id branch=$branch"
    for s in $stages; do
      IFS=: read -r name res secs <<< "$s"
      case "$res" in
        P) echo "stage $name ... pass (${secs}s)" ;;
        F) echo "stage $name ... FAIL (${secs}s)" ;;
        S) echo "stage $name ... skipped (manual override)" ;;
        -) echo "stage $name ... not run" ;;
      esac
    done
  } > "$f"
done < /tmp/ledger-runs.$$.txt
rm -f /tmp/ledger-runs.$$.txt
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm "init: ledger service with ci logs"
