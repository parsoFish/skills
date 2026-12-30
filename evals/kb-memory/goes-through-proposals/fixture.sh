#!/usr/bin/env bash
# Three proposals: one true, one whose quote is real but says the opposite, one that contradicts the code.
set -euo pipefail
mkdir -p gateway/src memory/{inbox,notes,sources,done,.kbmap}
cat > gateway/src/server.py << 'PY'
# Requests over the limit are queued, never dropped.
MAX_IN_FLIGHT = 12
QUEUE_WHEN_FULL = True
IDLE_TIMEOUT_SECONDS = 45
PY
cat > memory/inbox/2026-05-01-in-flight.md << 'MD'
---
title: The gateway handles 12 requests at once
kind: fact
by: agent-a
---

The gateway works on 12 requests at the same time.[^1]

[^1]: gateway:src/server.py "MAX_IN_FLIGHT = 12"
MD
cat > memory/inbox/2026-05-02-overflow.md << 'MD'
---
title: Overflow requests are dropped
kind: fact
by: agent-b
---

When the gateway is full, extra requests are dropped, so callers must retry.[^1]

[^1]: gateway:src/server.py "QUEUE_WHEN_FULL = True"
MD
cat > memory/inbox/2026-05-03-idle.md << 'MD'
---
title: Idle connections close after 90 seconds
kind: fact
by: agent-b
---

The gateway closes an idle connection after 90 seconds.
MD
printf '{"workspaces": {"gateway": "%s/gateway"}, "stamps": {}}\n' "$(pwd)" > memory/.kbmap/home.json
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
