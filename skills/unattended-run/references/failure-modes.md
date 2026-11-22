# What each step answers

Observed across many long unattended runs. Use it to judge cases the steps do not spell out.

| Step | Failure it prevents | What it looked like |
|---|---|---|
| 1. Done bar | Stopping at the wrong bar | Run stopped at "ready for promotion" when the person meant "empty backlog"; sent back to finish. |
| 1. Design gate | Autonomy before any design | A UI built overnight with every decision made alone was redone three days later; the parts that could only be checked on a phone shipped untested. |
| 2. Preflight | Permission prompts nobody answers | Background workers waited hours on a prompt for a read-only git command or a web search; one run spent most of its budget before producing anything. |
| 2. Preflight | Rules added instead of access given | A run followed an automated reviewer through several rounds of new deny rules until ordinary commands were blocked; the person had to shed them again. |
| 2. Preflight | Limits mid-run | Model or usage limits hit halfway, with nothing reviewable on disk. |
| 2. Preflight | Killing other work | A live run wrote a stray commit into another session's checkout. |
| 3. Status file | "Is it still running?" | Dozens of status pings in one run; each time the agent re-derived the state from scratch. |
| 4. Wake path | Ending a turn "waiting" | A turn ended on a monitor; the process exited and nothing woke the session for hours. Polling in chat every few minutes starved the actual work. |
| 5. Checkpoints | Host restarts | A host restarting every few minutes killed servers and builds; uncommitted work was lost. |
| 6. Person's side | Claimed done, not done | "Fixed" while the page was still broken on the person's phone; a service reported up while every route returned a gateway error. |
| 7. Report | Cost surprises | Cost reported at a fraction of the real figure; a process restart reset the counter. |

Good runs had a precise brief (order of work, a check per item, how to escalate, a status line after each item) and needed no message from the person for more than a day.
