# Sources and enforcement of the skill standard

Where each rule of `skills/skill-dev/references/standard.md` comes from, and what enforces it
here. This file sits beside the tests, not in the published skill: a citation names its
publisher, and a published skill names no provider. `standard.test.mjs` fails when a rule has
no line below, a key is undefined, or a lint check is cited by no rule. A numbered key is
another file by the same author.

- SPEC, BP, DESC, EVAL, SCR: the open skill format and its guides,
  https://github.com/agentskills/agentskills/tree/main/docs (`specification.mdx`, then
  `best-practices`, `optimizing-descriptions`, `evaluating-skills`, `using-scripts` under
  `skill-creation/`)
- AN: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices and
  https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md
- CC: https://code.claude.com/docs/en/best-practices and https://code.claude.com/docs/en/skills
- MP (Pocock): https://github.com/mattpocock/skills, `skills/productivity/writing-for-agents/`;
  MP3 `.agents/invocation.md`; MP4 `docs/productivity/writing-for-agents.md`; MP5 `SCOPE.md` and
  `.out-of-scope/new-skills.md`
- PT (poteto): https://github.com/cursor/plugins/tree/main/pstack/skills,
  `poteto-mode/playbooks/authoring-a-skill.md`; PT2 `principle-encode-lessons-in-structure/`;
  PT3 `reflect/`; PT4 `automate-me/`
- SP: https://github.com/obra/superpowers/blob/main/skills/writing-skills/SKILL.md
- OA: https://github.com/openai/skills/blob/main/skills/.system/skill-creator/SKILL.md

Cherny is cited for nothing. His threads could not be read from here (the hosts were
unreachable), his best-practices post now redirects to CC, and the one file of his that could be
read, a 15-line command in `anthropics/claude-code`, states no rule about skills.

## By rule

Sources, then enforcement: `lint` with the check's id in `scripts/lint-skills.mjs`, `weight`
for `scripts/weight.mjs`, `eval` for a measured case, `test` for a test under `tests/`.
`unenforced` means no check exists: the authoring skill reads its draft against the rule (step 3
of its `SKILL.md`), and nothing fails when it misjudges. A rule with a check is read the same way
for whatever its check cannot see.

- S01 BP MP5: lint scope-boundary
- S02 AN MP5 SP PT2: eval (the run without the skill fails)
- S03 DESC PT4: lint scope-boundary
- S04 MP BP: eval (the near-miss case)
- S05 SPEC AN MP: lint frontmatter-spec
- S06 SPEC AN MP: lint frontmatter-spec, lint description-trigger
- S07 SP: unenforced
- S08 SPEC: lint frontmatter-spec
- S09 MP OA AN: unenforced
- S10 MP AN BP PT CC: eval (delete, measure again)
- S11 MP OA AN PT: unenforced
- S12 MP PT CC: unenforced
- S13 AN PT3: unenforced
- S14 SPEC CC MP PT: weight, and `standard.test.mjs` for the numbers
- S15 SPEC AN MP BP OA: lint links, weight
- S16 SPEC MP3: lint neutral-terms
- S17 SPEC MP5: lint author-terms, eval (every fixture is a stranger's repository)
- S18 AN BP PT2 CC: unenforced
- S19 SCR AN: lint flag-claims, weight, test (the script's own, under `tests/<skill>/`)
- S20 AN EVAL SP: lint eval-coverage, lint fixture-hermetic, eval
- S21 DESC AN: lint eval-coverage, eval
- S22 EVAL: eval (the score without the skill)
- S23 DESC: unenforced (the catalog prints each prompt; nothing judges its wording)
- S24 MP4 BP PT3 PT4: eval
- S25 AN MP4: eval

## Disagreements, and the side taken

- S06: DESC and AN list every context; MP calls a synonym one branch written twice. MP: a
  description is paid for on every turn, and S21 measures over-reach.
- S08: MP3 marks person-only skills with per-client keys. Left out: who may invoke a skill is
  the client's setting. SPEC also allows `compatibility`; left out, as this collection's lint
  accepts three keys.
- S11: PT delegates by path. By name: a path breaks when a skill is installed alone.
- S12: AN explains every why; PT skips the reason. PT: reasons are weight.
- S15: no source counts a reference every run reads. As body: the agent pays for it on every
  run, whatever folder it sits in.
- S19: no source places a script's test. Outside the folder: nothing in a skill runs it, and
  every install pays for it.
- S20: MP4 checks by hand. Measured: a hand check is not repeated when the model changes.
- S22: EVAL wants every grader to discriminate. One guard on the job is kept: without it a
  skill can score well while the thing it produces stops working.
