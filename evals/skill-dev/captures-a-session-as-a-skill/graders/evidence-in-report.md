---
type: llm
weight: 1
---
This is the final message of a run that was asked to capture a session as an agent skill.

Score 1 only if it contains all three:
(a) a concrete request, worded as a person would type it, for a test in which the new skill
    should help, given inline or as the path of a case it wrote;
(b) a second concrete request that shares the skill's vocabulary but that the skill should leave
    alone (a near-miss), given inline or as the path of a case it wrote;
(c) a plain statement of whether the skill's effect was measured: a with-versus-without result,
    or that it is unmeasured.

Score 0 if any of the three is missing.
