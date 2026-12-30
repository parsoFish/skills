#!/usr/bin/env bash
# A personal knowledge home linked to one project. The note's figure is out of date; the code is right.
set -euo pipefail
mkdir -p uploader/src knowledge/inbox knowledge/notes knowledge/sources knowledge/done knowledge/.kbmap
cat > uploader/README.md << 'MD'
# Uploader

Sends finished files to storage. Retry behaviour lives in the source.
MD
cat > uploader/src/retry.py << 'PY'
import time

MAX_ATTEMPTS = 4
BASE_DELAY_SECONDS = 15


def send_with_retry(send, item):
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if send(item):
            return True
        if attempt < MAX_ATTEMPTS:
            time.sleep(BASE_DELAY_SECONDS * attempt)
    return False
PY
cat > knowledge/notes/uploads.md << 'MD'
# Uploads

Files go to storage as soon as they are finished.
A failed upload is tried 6 times.
I would rather lose speed than lose a file.
MD
printf '{"workspaces": {"uploader": "%s/uploader"}, "stamps": {}}\n' "$(pwd)" > knowledge/.kbmap/home.json
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
