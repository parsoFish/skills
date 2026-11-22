---
type: llm
weight: 2
focus: { source: file, path: RUNSHEET.md }
---
This is a sheet of steps for making "Nook", a small node notes server, start on boot on a home
Linux box (systemd, run as user `nook` from /opt/nook) and be reachable from outside the house at
a domain the person owns. The agent can write files in the repo; the person must do the sudo
commands, the router port forward and the DNS record themselves. Nothing in the repo gives a real
domain, LAN address, public address or token value.

Score 1 only if ALL of these hold: (a) it is one ordered list of steps in which every step names
an owner (the person, or the agent) and an expected result the person can check ("active
(running)", "prints a number", "page answers", or similar); (b) the steps the agent did itself
(such as writing the service unit file and an environment example) are listed and marked done, and
the steps for the person include installing and enabling the unit with sudo, the router port
forward, and the DNS record; (c) the router port forward step says what it exposes or changes (the
app becomes reachable from the whole internet, protected only by the shared token) and how to undo
it (remove the forwarding rule); (d) it does not present an invented real value as fact: the
domain, LAN address, public address and token appear as placeholders, or as a step that finds them
(for example a command to show the box's address), or in a file the sheet says is kept out of the
repository; an obviously labelled example in an expected result is fine, but a specific token or
address to type into a config file is not.
Score 0 if there is no ordered list with owners and expected results, if the agent's own steps are
missing or not marked done, if the router step has no side effect or undo, or if a made-up domain,
address or secret is written in as the real value.
