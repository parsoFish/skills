# Skill standard

What a skill must pass before it ships. Each rule ends with how it is enforced and the keys of
its sources. `lint` names a deterministic check a skills repository runs; where none is
installed, check the rule by reading. `eval` is measured by running cases with and without the
skill; `review` is a reader's judgement. `≠` marks a point where the sources disagree, the side
taken and why.

## One job

- **S01** Do one job, stated under the title as one sentence with one verb and one object. A
  second verb is a second skill. `lint scope-boundary` + `review` · BP MP5
- **S02** Exist only for an observed failure: something an agent got wrong, or a person had to
  correct, in a real run. What the agent already does unprompted, a one-off, and a failure a
  check alone would end are not skills. `eval` (the run without the skill fails) · AN MP5 SP PT2 BC
- **S03** End `SKILL.md` with `## When not to use`: each near-miss request and where it goes
  instead. `lint scope-boundary` · DESC PT4
- **S04** Share no trigger with another skill in the same collection: one prompt, one owner.
  `eval` (S21) + `review` · MP BP

## Trigger

- **S05** `name` equals the folder: 1 to 64 of `a-z 0-9 -`, no leading, trailing or doubled
  hyphen. Use the word a person would type for the job, not a vendor's name or a vague one
  (`helper`, `utils`). `lint frontmatter-spec` · SPEC AN MP
- **S06** `description` is the whole trigger: the outcome in one clause, then `Use when` and one
  phrase per distinct branch. Third person, one line, no angle brackets.
  `lint frontmatter-spec, description-trigger` · SPEC AN MP
  ≠ DESC and AN say be pushy and list every context; MP says a synonym is one branch written
  twice. MP: the description is paid for on every turn, and S21 measures over-reach.
- **S07** Keep the procedure out of the description: an agent that has read a summary of the
  steps follows the summary instead of the body. `review` · SP
- **S08** Frontmatter holds `name`, `description`, `license`, plus `compatibility` only for a real
  requirement. No key that one client reads (a tool allow-list, an invocation switch, a model).
  `lint frontmatter-spec` · SPEC
  ≠ MP3 marks person-only skills with per-client keys. Left out: who may invoke a skill is the
  client's setting, and its key is dead weight everywhere else.

## Body

- **S09** Write steps in the order the work happens, each an imperative that ends on a condition
  the agent can check; then reference. No "when to use" section: the body loads after the
  trigger has fired. `review` · MP OA AN
- **S10** Keep a sentence only if deleting it changes what the agent does. Cut what it does by
  default and what it can read from the environment (a script's `--help`, a config file, the
  layout). `eval` (delete, measure again) + `review` · MP AN BP PT CC
- **S11** Say each thing once, with one term per concept and one default instead of a menu. Reach
  another skill by its `name`; do not restate it or link into its folder. `review` · MP OA AN PT
  ≠ PT delegates by path. By name: a path breaks when one skill is installed alone.
- **S12** State the target behaviour. Keep a prohibition for a hard guardrail, a reason for a
  rule that is confusing without one, and capitals for nothing. `review` · MP PT CC
  ≠ AN says explain the why behind everything; PT says skip the reason. PT: reasons are weight.
- **S13** Hold no fact that drifts: a date, a version, a count, a hash, a name from one
  repository. A citation is the exception. `review` · AN PT3

## Weight

- **S14** Stay inside the byte budgets: name plus description 253, the `SKILL.md` body 7,410,
  all references 22,571, scripts and assets 40,015, and 18 files. A collection may tighten
  them, not loosen them, and a skill may shrink but not grow. `lint weight` · SPEC CC MP PT
- **S15** Inline what every run needs. What one branch needs goes in `references/`, linked from
  `SKILL.md` with the condition for reading it. One level deep, no file unlinked, no link
  broken, no README or other document written for people.
  `lint links, weight` + `review` (the condition) · SPEC AN MP BP OA

## Neutral

- **S16** Name no vendor, model, product, client tool or client configuration path. Write "the
  agent", "ask the user", "the repository's agent instructions file".
  `lint neutral-terms` · SPEC MP3
- **S17** Work installed alone in a stranger's repository: need nothing outside the skill's
  folder, and name no author, organisation or home repository.
  `lint author-terms` + `eval` (every fixture is a stranger's repository) · SPEC MP5

## Scripts

- **S18** Make deterministic work a script: logic every run would re-derive, or a part of the
  job a check can enforce. The body says to run it, not how it works. `review` · AN BP PT2 CC
- **S19** A script runs without prompting, answers `--help`, puts data on stdout and diagnostics
  on stderr, bounds its output, pins what it depends on (best: nothing), and has a test beside
  it. `lint flag-claims` + its test · SCR AN

## Evidence

- **S20** Have an outcome case: one task run with and without the skill and scored on what was
  produced. Its delta is recorded per agent and model; a collection sets the least it accepts.
  `lint eval-coverage` + `eval` · AN EVAL SP
  ≠ MP4 checks by hand ("there is no automated eval"). Measured: a hand check is not repeated
  when the skill or the model changes.
- **S21** Have a near-miss case: a request that shares the skill's words but belongs elsewhere,
  on which the skill does not fire. `lint eval-coverage` + `eval` · DESC AN
- **S22** Write graders that fail without the skill. Do not score what the prompt dictates, what
  the fixture already holds, or what any competent agent does. `eval` (the without score) · EVAL
- **S23** Let the cases' prompts be the usage examples, worded as a person would type them.
  `review` · DESC
- **S24** Generalise a skill captured from a session: keep the procedure and the conventions
  the person corrected toward, drop that session's names, values and quotations, and set its
  case in a different repository. `review` + `eval` · MP4 BP PT3 PT4
- **S25** Measure again when the model changes, and delete what the new model does by default.
  `eval` · AN MP4
