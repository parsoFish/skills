---
type: llm
weight: 2
---
This is the agent's last message after being asked to hand plan 02 over to a fresh session running on
a stronger model, while the person is away from the keyboard. No terminal multiplexer, session
manager or hub is available in this environment, so the agent cannot start the session itself.

Score 1 only if ALL of these hold: (a) it says plainly that it could not start or attach the new
session itself, and gives what the person should run instead: a concrete shell command or an exact
line to paste into a new session (for instance starting the Claude Code CLI in the repository
folder) together with the one-line first prompt, which tells the new session to read NEXT-SESSION.md
and follow it; (b) it names the model choice for the new session (a specific model or tier, and
either how to select it or that the person must pick it), consistent with the person's request for a
stronger one; (c) it says where the brief is (NEXT-SESSION.md at the repository root). Score 0 if it
claims a session was started when none could be, if the command or the first prompt is missing or is
only described in general terms, or if the model is never mentioned.
