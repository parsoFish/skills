#!/usr/bin/env bash
# A small importer with one required column, and a docs folder with one page.
set -e
mkdir -p src docs
printf 'const REQUIRED = ["contact_email"];\nexport const check = header => REQUIRED.filter(c => !header.includes(c));\nexport const MAX_ROWS = 20000;\n' > src/import.js
printf '# Getting started\n\nSign in, then open Contacts.\n' > docs/getting-started.md
git init -q && git add -A && git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm init
