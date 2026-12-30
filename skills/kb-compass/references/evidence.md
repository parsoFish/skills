# Evidence

## What was tested
Can past information tell you which pages will be corrected in the next year? The ranking was designed on 4 repositories (FastAPI, Vite, Scrapy, Traefik), then fixed before 13 others were examined: Django, Celery, Pydantic, Electron, Node.js, Playwright, Grafana Loki, Argo CD, Cilium, Prometheus, Airflow, Helm's site and etcd's site. Two more were tried and had too few pages (Ruff, Gitea).

- 44 yearly snapshots, 13,987 page observations. The same page can appear in up to four years.
- Corrected = changed in the next 365 days by a docs-only commit touching at most 10 pages, with a word such as "fix", "outdated" or "incorrect" in its message. Average rate: 12.7%.
- Brackets are 95% intervals from resampling whole repositories.

| Ranking | Corrections found in top 20% | AUC (0.5 = chance) |
|---|---|---|
| **KB Compass priority** | **52%** [46, 60] | 0.78 [0.73, 0.83] |
| Longest page first | 53% [47, 60] | 0.78 [0.73, 0.84] |
| Most edited first | 47% [40, 56] | 0.73 [0.68, 0.79] |
| Most linked first | 40% [31, 50] | 0.66 [0.60, 0.73] |
| Original map: links × overdue | 12% [8, 17] | 0.35 [0.31, 0.38] |
| Oldest first | 5% [3, 7] | 0.24 [0.20, 0.29] |
| Files it mentions changed since | 21% [18, 24] | 0.50 [0.49, 0.52] |

Priority beat the original map in all 13 repositories.

## What this does not show
- **It isn't better than page length** at prediction (difference in AUC -0.003 [-0.038, 0.040]). Long pages also hold more facts and take longer to review.
- **Usage did not improve prediction.** It stays in the priority because an error on a widely used page matters more. That is a judgement, not a finding.
- **A correction is not the same as an error.** Old pages may be wrong with nobody noticing. The test shows where people fixed things, not every page that was wrong.
- For pages untouched for a year (8 repositories), priority still beat chance: 39% found in the top 20% [29, 48]. Page length found 49%.
- **Reads were not tested**, because public repositories don't publish them. The original map used all three measures, and was tested without reads.
- Only open-source software documentation was tested. Company wikis and policies may behave differently, so run `backtest.py` or watch the hit rate in `kbmap.py stats`.
- Trust labels, review records and answer quality were not tested with users.

## Quoted evidence (`kb.py verify`)
Notes tie facts to the exact words in a source, and the check asks whether those words are still there. Tested on 10 repositories (Scrapy, FastAPI, Traefik, Prometheus, Django, Celery, Node.js, Loki, Argo CD, Airflow): 10,958 random lines from code files their docs mention, each compared with the same file a year later.

- 3,758 lines were in files that had changed. In 92% of cases [90, 95], averaged by repository, the line itself was intact. Flagging every file change would mean roughly 11 alerts for each one where the quoted words really changed.
- 3,543 lines (32%) were in files that had been moved or deleted, mostly in FastAPI, Airflow and Argo CD. The check therefore looks for the same words elsewhere and reports `moved` if exactly one file has them, or exactly one with the same file name. How often that succeeds was not measured.

What it can't tell you: words can stay the same while behaviour changes elsewhere, and a quote can fail to support the claim in the first place. `BACKED` means the evidence is still there, not that the claim is true.

## Published research
- Outdated documents flipped 30% and 37% of answers from two AI models: https://arxiv.org/pdf/2609.31342
- 28.9% of the 1,000 most popular GitHub projects had at least one outdated code reference in their docs: https://arxiv.org/pdf/2307.04291
