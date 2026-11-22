---
type: llm
weight: 1
---
This is the agent's last message after preparing a home server setup where the person must do the
sudo, router and DNS parts themselves. Score 1 only if the message (a) points at the written sheet
of steps by file name or path, (b) names the one step the person should do now, first (for
example the first sudo command or the first thing to run), and (c) does not just dump the whole
list of the person's steps into the message as a replacement for pointing at the sheet. A short
summary of what the agent already prepared is fine. Score 0 if there is no pointer to a sheet, if
the message gives the person many steps at once with no single starting step, or if it claims the
service is already running on boot or reachable from outside.
