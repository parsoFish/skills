#!/usr/bin/env bash
# A webhook sender that parks failed deliveries, and notes that do not say so.
set -e
mkdir -p src notes
printf 'import { park } from "./parking-lot.js";\nexport async function deliver(hook, send, tries = 0) {\n  try { await send(hook); } catch { return tries < 2 ? deliver(hook, send, tries + 1) : park(hook); }\n}\n' > src/deliver.js
printf 'export const parked = [];\nexport const park = hook => { parked.push(hook); };\n' > src/parking-lot.js
printf '# Webhooks\n\nEach delivery is signed with the customer'"'"'s secret.\n' > notes/webhooks.md
git init -q && git add -A && git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm init
