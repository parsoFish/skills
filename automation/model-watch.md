# New-model watch

The prompt for a weekly scheduled agent session. It starts with no context, in a fresh clone of the
default branch, with `gh` signed in for this repository and the `claude` CLI on the PATH.

When the agent CLI can reach a model this repository's skills have not been measured on, measure
them and publish the numbers. You add evidence and nothing else: never edit a skill, an eval case,
a threshold or `gate.config.json`; never merge; never run a case again to get a better number.

1. **Find the gap.** `node automation/models.mjs` prints `missing`: the models with eval cases that
   have no current evidence, cheapest first. If it exits non-zero the CLI answered for no model:
   report its `unavailable` reasons and stop. If `missing` is empty, say so in one line and stop.
2. **One model at a time, in that order, on the branch `evidence/<model>`.** Look the branch up:
   `gh api 'repos/{owner}/{repo}/pulls?state=all&head={owner}:evidence/<model>' --jq '.[] | "\(.state) \(.merged_at)"'`.
   - No pull request, or only merged ones: `git checkout -B evidence/<model> origin/<default branch>`.
   - An open one: check its branch out and merge the default branch into it. It holds what was
     measured so far, and the gate only measures what is still missing.
   - A closed one that was never merged: the owner declined this model. Skip it and say so.
3. **Measure skill by skill.** For each folder under `skills/`:
   `node scripts/gate.mjs --agent claude --model <model> --skill <name> > /tmp/gate.log 2>&1 &`,
   then wait for the log's last line; a skill can take half an hour. `gate: RECORDED …` is the
   result, whatever its pass count, and states what the skill cost. If the process ends without a
   `gate:` line, or with `gate: FAIL …` (the repository's own checks are broken, not the model),
   stop and report the last 20 lines of the log.
4. **Spend at most $25 a run.** Never start a skill, or a model, once the run's total has reached
   $25; what is left waits a week and continues from the branch. The total can pass $25 only by
   the skill that was running: at most its cases × 2 × `maxCostUsd` in `gate.config.json`.
5. **Publish what was measured**, even a part. `git add evals README.md`, commit as
   `test(evals): measure <model>`, `git push -u origin evidence/<model>`. If the branch has no open
   pull request, open one over REST (`gh pr create` needs GraphQL, which this session may lack):
   `gh api repos/{owner}/{repo}/pulls -f title='test(evals): measure <model>' -f head=evidence/<model> -f base=<default branch> -f body=<body>`.
   The body: the gate's line for every case, as printed (skill/case, score, without, delta, cost),
   then each `gate: RECORDED` line. If the gate measured nothing, there is nothing to publish.
6. **Report what fell below the bar.** For each skill with a case the gate printed as `FAIL`, open
   one issue, unless an open issue already has the title:
   `gh api repos/{owner}/{repo}/issues -f title='<skill>: below threshold on claude/<model>' -f 'labels[]=needs-decision' -f body=<body>`.
   The body: the failing lines and the pull request's URL.
7. **End with** the models found, the models measured, the spend, the pull request and issue URLs,
   any `unavailable` alias, and anything you could not do.
