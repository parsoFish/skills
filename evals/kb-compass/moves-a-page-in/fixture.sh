#!/usr/bin/env bash
# A knowledge home linked to one project whose rollback page is to be moved in.
set -euo pipefail
mkdir -p shop/docs knowledge/{inbox,notes,sources,done,.kbmap}
printf '# Shop\n\nThe storefront. See docs/.\n' > shop/README.md
cat > shop/docs/rollback.md << 'MD'
# Rolling back a release

Run `./ship back` from the release branch. It restores the previous image in about two minutes.
Database changes are not undone. See [migrations](migrations.md).
MD
printf '# Migrations\n\nForward only.\n' > shop/docs/migrations.md
printf '{"workspaces": {"shop": "%s/shop"}, "stamps": {}}\n' "$(pwd)" > knowledge/.kbmap/home.json
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init
