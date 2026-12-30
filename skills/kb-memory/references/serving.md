# Serving the memory to models

`mem.py serve` speaks the Model Context Protocol: revision 2026-07-28, and the handshake revisions 2025-03-26 to 2025-11-25.

## The tools a model sees

| Tool | Does | Changes accepted pages |
|---|---|---|
| `recall` | Searches, with a trust label on each result | No |
| `read_page` | Prints one page, 200 lines at a time | No |
| `remember` | Puts a proposal in `inbox/` | No |
| `report_wrong` | Puts a report in `inbox/` | No |

There is no tool to accept, edit or delete, and that is deliberate. A model that can write its own memory can make a mistake permanent, and the next model will treat it as known.

Four short tools suit small local models better than many. If a model doesn't call `recall` by itself, put one line in its system prompt: "Before answering about me, my machines or my projects, call recall."

## Connect a client

**An app that starts programs (stdio).** Most take a block like this:

```json
{"mcpServers": {"memory": {"command": "python3", "args": ["/full/path/to/kb-memory/scripts/mem.py", "serve", "--home", "/full/path/to/knowledge", "--name", "agent-name"]}}}
```

`--name` is written on each proposal, so give each agent its own.

**An app that takes a web address.** Start `mem.py serve --port 8765` and give it `http://127.0.0.1:8765/mcp`. If it runs in a container, 127.0.0.1 means the container; use that system's name for the host and add `--allow-host NAME`.

Check it is up: `curl http://127.0.0.1:8765/health`.

## Safety

- It listens on 127.0.0.1 unless told otherwise, and refuses to listen wider without a token.
- For a token: put at least 24 random characters in a file, `chmod 600` it, and pass `--token-file`. Clients send `Authorization: Bearer ...`. Never put the token on a command line.
- Traffic isn't encrypted. Across a network, use it only inside a private one such as a VPN.
- Anyone who can use a connected chat page can read the whole memory. Limit who has the tool in that app's settings.
- `--compass` widens what models can read to every linked folder. Files that look like keys, `.env` and `secrets/` are never shown, and lines that look like passwords are hidden, but no filter catches everything.
- Proposals stop at 200 waiting, 8,000 characters each, so a looping agent can't fill the disk.

## Keep it running

Use the system's own service manager (launchd, systemd, or a scheduled task) to start the command at login and restart it if it stops. The server keeps nothing in memory that matters: stop it at any time, and back up the folder, not the process.
