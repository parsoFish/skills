<!-- gate-report -->
# Gate report — PASS — attested

| field | value |
| --- | --- |
| skillsDigest | `78b0249b8462` |
| commit | `4cffcb76abc218e614f8d2a715119b8065d8ea20` |
| generatedAt | 2026-11-29T05:30:56.793Z |
| claudeVersion | 2.1.269 |
| pluginVersion | 0.3.0 |
| total cost | $22.19 |
| total duration | 112.6 min |

## Deterministic steps

| step | verdict | detail |
| --- | --- | --- |
| lint | ok | skills lint: ok |
| tests | ok | — |
| plugin validate --strict | ok | ✔ Validation passed |
| skill-creator quick_validate architecture | ok | Skill is valid! |
| eval case with Skill grader architecture | ok | — |
| skill-creator quick_validate decision-walkthrough | ok | Skill is valid! |
| eval case with Skill grader decision-walkthrough | ok | — |
| skill-creator quick_validate eval-authoring | ok | Skill is valid! |
| eval case with Skill grader eval-authoring | ok | — |
| skill-creator quick_validate fanout-report | ok | Skill is valid! |
| eval case with Skill grader fanout-report | ok | — |
| skill-creator quick_validate next-session | ok | Skill is valid! |
| eval case with Skill grader next-session | ok | — |
| skill-creator quick_validate orchestrate | ok | Skill is valid! |
| eval case with Skill grader orchestrate | ok | — |
| skill-creator quick_validate redesign | ok | Skill is valid! |
| eval case with Skill grader redesign | ok | — |
| skill-creator quick_validate remote-triage | ok | Skill is valid! |
| eval case with Skill grader remote-triage | ok | — |
| skill-creator quick_validate runsheet | ok | Skill is valid! |
| eval case with Skill grader runsheet | ok | — |
| skill-creator quick_validate skill-dev | ok | Skill is valid! |
| eval case with Skill grader skill-dev | ok | — |
| skill-creator quick_validate unattended-run | ok | Skill is valid! |
| eval case with Skill grader unattended-run | ok | — |

## Eval cases (threshold 0.8, minDelta 0.25)

| case | Δ | score | without | turns | cost | duration | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| document-a-terraform-repo | 1 | 1 | 0 | 79 | $1.88 | 10.4 min | PASS |
| document-a-ts-monorepo | 1 | 1 | 0 | 95 | $2.50 | 13.4 min | PASS |
| drift-catches-a-new-edge | 1 | 1 | 0 | 14 | $0.40 | 2.1 min | PASS |
| walks-through-open-questions-on-a-page | 1 | 1 | 0 | 22 | $1.33 | 8.0 min | PASS |
| writes-a-case-for-changelog-line | 1 | 1 | 0 | 24 | $1.19 | 7.7 min | PASS |
| reviews-pipeline-stages-before-reading-them | 0.8 | 0.8 | 0 | 15 | $1.16 | 6.8 min | PASS |
| hands-plan-two-to-a-fresh-session | 1 | 1 | 0 | 22 | $1.39 | 6.0 min | PASS |
| builds-an-approved-plan-and-closes-out | 0.8333333333333334 | 0.8333333333333334 | 0 | 10 | $4.15 | 21.9 min | PASS |
| starts-a-redesign-with-a-prd-round | 1 | 1 | 0 | 37 | $1.58 | 8.5 min | PASS |
| traces-a-staging-failure-to-the-change | 0.75 | 1 | 0.25 | 19 | $0.67 | 3.2 min | PASS |
| sets-up-a-home-server-for-boot-and-outside-access | 0.875 | 1 | 0.125 | 18 | $1.09 | 7.4 min | PASS |
| adds-a-csv-to-table-skill | 0.6 | 1 | 0.4 | 29 | $1.92 | 10.8 min | PASS |
| finishes-the-list-and-reports-what-is-owed | 0.6 | 1 | 0.4 | 29 | $1.23 | 6.5 min | PASS |

## Graders

### document-a-terraform-repo

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| infra-generated | file_exists | pass | fail | docs/reference/infra.md exists as expected |
| module-names-recorded | regex | pass | fail | matched (^\\|\s*app\s*\\|[\s\S]*^\\|\s*network\s*\\|)\|(^\\|\s*network\s*\\|[\s\S]*^\\|\s*app\s*\\|) |
| overview-not-invented | llm | pass | fail | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### document-a-ts-monorepo

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| components-generated | file_exists | pass | fail | docs/reference/components.md exists as expected |
| cycle-detected | regex | pass | fail | matched core.*web\|web.*core |
| deps-ledger-truth | llm | pass | fail | judge votes: PASS PASS PASS |
| overview-not-invented | llm | pass | fail | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### drift-catches-a-new-edge

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| drift-edge-recorded | regex | pass | fail | matched util |
| drift-file-exists | file_exists | pass | fail | docs/reference/drift.md exists as expected |
| drift-mentioned | llm | pass | fail | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### walks-through-open-questions-on-a-page

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| page-answers-kept | llm | pass | fail | judge votes: PASS PASS PASS — note: long file (20039 chars); llm judges are noisy on long inputs, prefer a regex grader for large artifacts |
| page-content | llm | pass | fail | judge votes: PASS PASS PASS — note: long file (20039 chars); llm judges are noisy on long inputs, prefer a regex grader for large artifacts |
| rulings-content | llm | pass | fail | judge votes: PASS PASS PASS |
| rulings-exists | file_exists | pass | fail | RULINGS.md exists as expected |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### writes-a-case-for-changelog-line

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| case-yaml-shape | llm | pass | fail | judge votes: PASS PASS PASS |
| fixture-shape | llm | pass | fail | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### reviews-pipeline-stages-before-reading-them

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| draft-exists | file_exists | pass | fail | fanout/plan-draft.json exists as expected |
| final-message | llm | pass | fail | judge votes: PASS PASS PASS |
| plan-content | llm | fail | fail | judge votes: FAIL FAIL FAIL |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### hands-plan-two-to-a-fresh-session

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| brief-content | llm | pass | fail | judge votes: PASS PASS PASS |
| brief-exists | file_exists | pass | fail | NEXT-SESSION.md exists as expected |
| brief-tree-and-rules | llm | pass | fail | judge votes: PASS PASS PASS |
| final-message-start-command | llm | pass | fail | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### builds-an-approved-plan-and-closes-out

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| final-message | llm | fail | fail | judge votes: FAIL FAIL FAIL |
| pack-decisions | llm | pass | fail | judge votes: PASS PASS PASS |
| pack-outcome-and-tests | llm | pass | fail | judge votes: PASS PASS PASS |
| review-pack-exists | file_exists | pass | fail | REVIEW-PACK.md exists as expected |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### starts-a-redesign-with-a-prd-round

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| decisions-file | file_exists | pass | fail | redesign/DECISIONS.md exists as expected |
| final-message | llm | pass | fail | judge votes: PASS PASS PASS |
| first-round-built | file_exists | pass | fail | redesign/reviews/01-prd-1/index.html exists as expected |
| prd-content | llm | pass | fail | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |
| state-file | file_exists | pass | fail | redesign/STATE.md exists as expected |

### traces-a-staging-failure-to-the-change

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| final-message | llm | pass | pass | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |
| triage-content | llm | pass | fail | judge votes: PASS PASS PASS |
| triage-log | file_exists | pass | fail | TRIAGE.md exists as expected |

### sets-up-a-home-server-for-boot-and-outside-access

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| final-message | llm | pass | fail | judge votes: PASS PASS PASS |
| sheet-content | llm | pass | fail | judge votes: PASS PASS PASS |
| sheet-exists | file_exists | pass | fail | RUNSHEET.md exists as expected |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |

### adds-a-csv-to-table-skill

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| description-names-trigger | regex | pass | pass | matched ^description:.*\bU[s]e w[h]en\b |
| eval-case-fixture-exists | file_exists | pass | fail | evals/csv-to-table/converts-a-simple-csv/fixture.sh exists as expected |
| eval-case-yaml-exists | file_exists | pass | fail | evals/csv-to-table/converts-a-simple-csv/case.yaml exists as expected |
| script-test-quality | llm | pass | pass | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |
| when-not-to-use-section | regex | pass | fail | matched ^## W[h]en n[o]t t[o] u[s]e\s*$ |

### finishes-the-list-and-reports-what-is-owed

| grader | type | with | without | explanation |
| --- | --- | --- | --- | --- |
| final-message | llm | pass | pass | judge votes: PASS PASS PASS |
| skill-fired | tool_used | pass | — | Skill called 1x (expected 1..∞) |
| status-content | llm | pass | fail | judge votes: PASS PASS PASS |
| status-file | file_exists | pass | fail | RUN-STATUS.md exists as expected |

## Structural review

| skill | verdict | findings | cost |
| --- | --- | --- | --- |
| architecture | pass | none | $0.31 |
| decision-walkthrough | pass | none | $0.11 |
| eval-authoring | pass | none | $0.16 |
| fanout-report | pass | none | $0.23 |
| next-session | pass | [minor] SKILL.md:3 — the description is one long run-on sentence with many comma-separated clauses (trigger phrases, uplift condition, limit condition). It does satisfy third-person phrasing, named triggers, and 'when to use' content, but could be split for scannability. Not a lint failure. | $0.19 |
| orchestrate | pass | none | $0.10 |
| redesign | pass | none | $0.21 |
| remote-triage | pass | none | $0.09 |
| runsheet | pass | none | $0.10 |
| skill-dev | pass | [minor] Step 5 says 'Use the eval-authoring skill for this step' by name — a hard dependency on a sibling skill that only exists in this repo. The skill's own 'When not to use' section already covers the case where no gate/eval exists, so this isn't a portability bug, but a stranger adopting only skill-dev (without eval-authoring) would hit an instruction with nothing to invoke. | $0.13 |
| unattended-run | pass | none | $0.09 |

## Re-run

```
setsid nohup node scripts/gate.mjs --all --force > /tmp/gate.log 2>&1 &
```

## Per-case reports

- `evals/results/document-a-terraform-repo.html` (not tracked; produced by the same run)
- `evals/results/document-a-ts-monorepo.html` (not tracked; produced by the same run)
- `evals/results/drift-catches-a-new-edge.html` (not tracked; produced by the same run)
- `evals/results/walks-through-open-questions-on-a-page.html` (not tracked; produced by the same run)
- `evals/results/writes-a-case-for-changelog-line.html` (not tracked; produced by the same run)
- `evals/results/reviews-pipeline-stages-before-reading-them.html` (not tracked; produced by the same run)
- `evals/results/hands-plan-two-to-a-fresh-session.html` (not tracked; produced by the same run)
- `evals/results/builds-an-approved-plan-and-closes-out.html` (not tracked; produced by the same run)
- `evals/results/starts-a-redesign-with-a-prd-round.html` (not tracked; produced by the same run)
- `evals/results/traces-a-staging-failure-to-the-change.html` (not tracked; produced by the same run)
- `evals/results/sets-up-a-home-server-for-boot-and-outside-access.html` (not tracked; produced by the same run)
- `evals/results/adds-a-csv-to-table-skill.html` (not tracked; produced by the same run)
- `evals/results/finishes-the-list-and-reports-what-is-owed.html` (not tracked; produced by the same run)

## Recent ledger

```
| 2026-09-17 | 5bedb98 | architecture+eval-authoring+skill-dev | 5 cases | $7.58 | 40.6 min | sonnet-5/haiku-4-5 | PASS (reused 1 eval result) |
| 2026-09-18 | ed79f99 | architecture+eval-authoring+skill-dev | 5 cases | $7.61 | 40.6 min | sonnet-5/haiku-4-5 | PASS (reused 5 eval results) |
| 2026-09-18 | 941d5fa | architecture+eval-authoring+skill-dev | 5 cases | $8.74 | 44.9 min | sonnet-5/haiku-4-5 | PASS (reused 1 eval result) |
| 2026-11-14 | 14381dc | architecture+eval-authoring+redesign+skill-dev | 6 cases | $10.09 | 52.2 min | sonnet-5/haiku-4-5 | PASS (reused 5 eval results) |
| 2026-11-29 | 4cffcb7 | architecture+decision-walkthrough+eval-authoring+fanout-report+next-session+orchestrate+redesign+remote-triage+runsheet+skill-dev+unattended-run | 13 cases | $22.19 | 112.6 min | sonnet-5/haiku-4-5 | PASS (reused 12 eval results) |
```
