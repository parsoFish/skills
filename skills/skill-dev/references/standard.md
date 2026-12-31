# Skill standard

What a skill must pass before it ships.

## One job

- **S01** One job, stated under the title in one sentence with one verb and one object. A second
  verb is a second skill.
- **S02** It exists for an observed failure: something an agent got wrong, or a person had to
  correct, in a real run. What the agent does unprompted, a one-off, and a failure a check alone
  would end are not skills.
- **S03** `SKILL.md` ends with `## When not to use`: at least two near-miss requests, each with
  what takes it instead: a skill, a file, a command, a person, or the agent with no skill.
- **S04** No trigger shared with another skill of the collection: one prompt, one owner.

## Trigger

- **S05** `name` equals the folder: 1 to 64 of `a-z 0-9 -`, no leading, trailing or doubled
  hyphen; the word a person would type for the job, not a vendor's or a vague one.
- **S06** `description` is the whole trigger: the outcome in one clause, then `Use when` and one
  phrase per distinct branch (a synonym is the same branch twice). Third person, one line, no
  angle brackets.
- **S07** No procedure in the description: an agent follows a summary of the steps instead of
  the body.
- **S08** Frontmatter holds `name`, `description` and `license`: no key that one client reads (a
  tool allow-list, an invocation switch, a model).

## Body

- **S09** Steps in the order the work happens, each an imperative ending on a condition the agent
  can check. No "when to use" section: the body loads after the trigger fired.
- **S10** A sentence stays only if deleting it changes what the agent does. Cut what it does by
  default and what it can read from the environment.
- **S11** Each thing once, one term per concept, one default instead of a menu. Reach another
  skill by its `name`; do not restate it or link into its folder.
- **S12** State the target behaviour. A prohibition only for a hard guardrail, a reason only
  where the rule confuses without one, capitals for nothing.
- **S13** No fact that drifts: a date, a version, a count, a hash, a name from one repository.

## Weight

- **S14** Inside the byte budgets: name plus description 253, the `SKILL.md` body 7,410, all
  references 22,571, scripts and assets 40,015, and 18 files. A skill may shrink, not grow.
- **S15** Inline what every run needs; a reference every run reads counts as body. What one
  branch needs goes in `references/`, linked from `SKILL.md` with the condition for reading it:
  one level deep, no file unlinked, no document written for people.

## Neutral

- **S16** No vendor, model, product, client tool or client configuration path. Write "the agent",
  "ask the user", "the repository's agent instructions file".
- **S17** It works installed alone in a stranger's repository: nothing needed from outside its
  folder; no author, organisation or home repository named.

## Scripts

- **S18** Deterministic work is a script, or a check the repository already has: logic every run
  would re-derive, or a part of the job a check can enforce. The body says to run it, not how it
  works.
- **S19** A script runs without prompting, prints its usage on request, puts data on stdout and
  diagnostics on stderr, bounds its output, pins what it depends on, and has a test, written
  first and kept outside the skill's folder.

## Evidence

- **S20** An outcome case: one task, in a fixture built offline, run with and without the skill
  and scored on what was produced. The delta is recorded per agent and model.
- **S21** A near-miss case: a request that shares the skill's words but belongs elsewhere, on
  which the skill does not load.
- **S22** Graders fail without the skill: none scores what the prompt dictates, what the fixture
  holds, or what any competent agent does. One guard may score the job itself, so that the skill
  cannot pass by breaking it.
- **S23** The cases' prompts are the usage examples, worded as a person would type them.
- **S24** A skill captured from a session keeps the procedure and the conventions the person
  corrected toward, drops that session's names, values and quotations, and sets its case in a
  different repository.
- **S25** Measure again when the model changes; delete what the new model does by default.
